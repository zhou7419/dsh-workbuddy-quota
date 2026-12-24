/**
 * dsh-workbuddy-quota — server half.
 *
 * One Host plugin for WorkBuddy accounts:
 *   - manages a dynamic account list (device authorization, delete)
 *   - shows account credit summaries
 *   - runs daily check-ins inside the Host (staggered one minute apart) and
 *     batch check-ins, with persistent logs
 *   - refreshes rotated access/refresh token pairs under a per-account lock
 *
 * The browser never receives access/refresh tokens. The client calls the exact
 * Fetch route `/api/workbuddy-quota` mounted inside Connection's fence.
 *
 * @module dsh-workbuddy-quota
 */
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { timeoutSignal, WorkBuddyError, errorRecord, roundTo, toNumber, formatMoney, readJsonFile, writeJsonAtomic } from "./util.js";
import { WORKBUDDY_MODELS, createWorkBuddyModelAdapter, normalizeVisibleModels } from "./model.js";
import {
	readCredentials,
	saveCredentials,
	fetchQuotaSummary,
	runCheckin,
	refreshCredentials,
	startAuth,
	pollAuth,
	normalizeDeepSeekSummary
} from "./workbuddy.js";

const name = "dsh-workbuddy-quota";
/** Connection owns the exact Fetch route registry inside the auth fence. */
const inject = ["connection", "credentials", "timer", "llm"];

/** Exact Fetch route served under the shared `/api` channel. */
const RPC_PATH = "/api/workbuddy-quota";

const DEFAULT_BASE_URL = "https://www.workbuddy.cn";
const DEFAULT_REFRESH_URL = "https://copilot.tencent.com/v2/plugin/auth/token/refresh";
const DEFAULT_AUTH_BASE_URL = "https://copilot.tencent.com";
const DEFAULT_DEEPSEEK_BASE_URL = "https://api.deepseek.com";
const DEEPSEEK_BALANCE_PATH = "/user/balance";
const DEFAULT_DEEPSEEK_API_KEY_REF = "DEEPSEEK_API_KEY";
const DEFAULT_CHECKIN_TIME = "09:05";
const DEFAULT_CHECKIN_INTERVAL_MS = 60_000;
const DEFAULT_CHECKIN_TIME_ZONE = "Asia/Shanghai";
const AUTH_TTL_MS = 15 * 60 * 1000;
const CHECKIN_TICK_MS = 30_000;
const LOG_LIMIT = 500;

const ACCOUNT_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

function defaultDataDir() {
	const home = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
	return path.join(home, "workbuddy");
}

function resolveConfig(raw) {
	const dataDir = typeof raw?.dataDir === "string" && raw.dataDir.length > 0 ? raw.dataDir : defaultDataDir();
	const legacy = [];
	if (typeof raw?.credentialsPath === "string" && raw.credentialsPath.length > 0) legacy.push(raw.credentialsPath);
	if (typeof raw?.secondaryCredentialsPath === "string" && raw.secondaryCredentialsPath.length > 0) {
		legacy.push(raw.secondaryCredentialsPath);
	}
	return {
		dataDir,
		accountsFile: path.join(dataDir, "accounts.json"),
		credentialsDir: path.join(dataDir, "accounts"),
		stateFile: path.join(dataDir, "state.json"),
		settingsFile: path.join(dataDir, "settings.json"),
		logFile: path.join(dataDir, "checkin.log"),
		baseURL: raw?.baseURL ?? DEFAULT_BASE_URL,
		refreshURL: raw?.refreshURL ?? DEFAULT_REFRESH_URL,
		authBaseURL: raw?.authBaseURL ?? DEFAULT_AUTH_BASE_URL,
		modelBaseURL: raw?.modelBaseURL ?? raw?.authBaseURL ?? DEFAULT_AUTH_BASE_URL,
		visibleModels: normalizeVisibleModels(raw?.visibleModels),
		refreshIntervalMs: raw?.refreshIntervalMs ?? 30_000,
		requestTimeoutMs: raw?.requestTimeoutMs ?? 10_000,
		deepseekBaseURL: raw?.deepseekBaseURL ?? DEFAULT_DEEPSEEK_BASE_URL,
		deepseekApiKeyRef: raw?.deepseekApiKeyRef ?? DEFAULT_DEEPSEEK_API_KEY_REF,
		checkinEnabled: raw?.checkinEnabled !== false,
		checkinTime: typeof raw?.checkinTime === "string" && /^\d{1,2}:\d{2}$/.test(raw.checkinTime) ? raw.checkinTime : DEFAULT_CHECKIN_TIME,
		checkinIntervalMs:
			typeof raw?.checkinIntervalMs === "number" && Number.isFinite(raw.checkinIntervalMs) && raw.checkinIntervalMs >= 0
				? raw.checkinIntervalMs
				: DEFAULT_CHECKIN_INTERVAL_MS,
		checkinTimeZone:
			typeof raw?.checkinTimeZone === "string" && raw.checkinTimeZone.length > 0
				? raw.checkinTimeZone
				: DEFAULT_CHECKIN_TIME_ZONE,
		legacyCredentialsPaths: legacy
	};
}

function parseCheckinMinutes(value) {
	const match = /^(\d{1,2}):(\d{2})$/.exec(String(value));
	if (!match) return 9 * 60 + 5;
	const h = Math.min(23, Math.max(0, Number(match[1])));
	const m = Math.min(59, Math.max(0, Number(match[2])));
	return h * 60 + m;
}

/** Parts of `date` in an IANA time zone, used for daily scheduling dates. */
function zonedParts(date, timeZone) {
	try {
		const formatter = new Intl.DateTimeFormat("en-GB", {
			timeZone,
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
			hourCycle: "h23"
		});
		const parts = {};
		for (const part of formatter.formatToParts(date)) {
			if (part.type !== "literal") parts[part.type] = part.value;
		}
		return {
			dateKey: `${parts.year}-${parts.month}-${parts.day}`,
			minutes: Number(parts.hour) * 60 + Number(parts.minute) + Number(parts.second) / 60
		};
	} catch {
		const d = date;
		const pad = (n) => String(n).padStart(2, "0");
		return {
			dateKey: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
			minutes: d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60
		};
	}
}

function makeErrorEnvelope(code, message, details) {
	return { ok: false, error: { code, message, details: details ?? {} } };
}

function createRuntime(ctx, config) {
	const wait = (ms) =>
		typeof ctx.timeout === "function"
			? ctx.timeout(ms)
			: new Promise((resolve) => setTimeout(resolve, ms));
	const logger = ctx.logger ?? console;

	/** @type {{version:number, accounts:Array<object>}} */
	let registry = { version: 1, accounts: [] };
	/** @type {{version:number, accounts:Record<string, object>}} */
	let state = { version: 1, accounts: {} };
	/** @type {{version:number, sidebar:{enabled:boolean, accounts:Record<string, boolean>, deepseek:boolean}, models:null|{visible:string[]}}} */
	let settings = { version: 1, sidebar: { enabled: true, accounts: {}, deepseek: true }, models: null };
	/** @type {Map<string, {lastFetch: any, lastAt: number, pending: Promise<any>|null}>} */
	const quotaStates = new Map();
	/** @type {Map<string, Promise<object>>} */
	const inFlight = new Map();
	/** @type {Map<string, {id:string, state:string, authUrl:string, createdAt:number, expiresAt:number}>} */
	const pendingAuth = new Map();
	/** @type {null | {running:boolean, reason:string, total:number, index:number, accountIds:string[], currentAccountId:string|null, startedAt:string, finishedAt:string|null, results:Array<object>}} */
	let batch = null;

	const credentialPath = (account) => path.join(config.credentialsDir, `${account.id}.json`);
	const accountLabel = (account) =>
		(account.label && String(account.label)) ||
		(account.nickname && String(account.nickname)) ||
		(account.uid ? `WorkBuddy ${String(account.uid).slice(0, 8)}` : "WorkBuddy");

	async function saveRegistry() {
		await writeJsonAtomic(fs, config.accountsFile, registry, 0o600);
	}

	async function saveState() {
		await writeJsonAtomic(fs, config.stateFile, state, 0o600);
	}

	async function saveSettings() {
		await writeJsonAtomic(fs, config.settingsFile, settings, 0o600);
	}

	function displaySettings() {
		const sidebar = settings.sidebar && typeof settings.sidebar === "object" ? settings.sidebar : {};
		const accounts = {};
		if (sidebar.accounts && typeof sidebar.accounts === "object") {
			for (const [id, value] of Object.entries(sidebar.accounts)) {
				if (typeof value === "boolean") accounts[id] = value;
			}
		}
		return {
			sidebarEnabled: sidebar.enabled !== false,
			accounts,
			deepseek: sidebar.deepseek !== false
		};
	}

	function visibleModels() {
		if (settings.models && Array.isArray(settings.models.visible)) return settings.models.visible;
		return config.visibleModels ?? WORKBUDDY_MODELS;
	}

	function modelSettings() {
		return {
			available: [...WORKBUDDY_MODELS],
			visible: [...visibleModels()],
			customized: settings.models !== null
		};
	}

	async function appendLog(entry) {
		const line = JSON.stringify({ time: new Date().toISOString(), ...entry });
		try {
			await fs.appendFile(config.logFile, `${line}\n`, { mode: 0o600 });
		} catch (error) {
			logger.warn?.(`workbuddy: could not append check-in log: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	async function readLogs(limit) {
		try {
			const text = await fs.readFile(config.logFile, "utf8");
			const lines = text.split("\n").filter((line) => line.trim().length > 0);
			const entries = [];
			for (let i = lines.length - 1; i >= 0 && entries.length < limit; i -= 1) {
				try {
					entries.push(JSON.parse(lines[i]));
				} catch {
					// Ignore a torn trailing line from a crash.
				}
			}
			return entries;
		} catch (error) {
			if (error && error.code === "ENOENT") return [];
			throw error;
		}
	}

	async function migrateLegacyAccounts() {
		const accounts = [];
		const labels = ["WorkBuddy", "WorkBuddy 2"];
		for (let index = 0; index < config.legacyCredentialsPaths.length; index += 1) {
			const legacyPath = config.legacyCredentialsPaths[index];
			let cred;
			try {
				cred = await readJsonFile(fs, legacyPath, "无法读取 WorkBuddy 凭证文件");
			} catch (error) {
				if (error && error.code === "ENOENT") continue;
				logger.warn?.(`workbuddy: skip legacy credentials ${legacyPath}: ${error instanceof Error ? error.message : String(error)}`);
				continue;
			}
			if (!cred || typeof cred !== "object" || Array.isArray(cred)) continue;
			const id = index === 0 ? "primary" : index === 1 ? "secondary" : `wb-import-${index + 1}`;
			const file = path.join(config.credentialsDir, `${id}.json`);
			await saveCredentials(file, cred);
			const nickname = typeof cred.nickname === "string" ? cred.nickname : "";
			accounts.push({
				id,
				label: nickname || labels[index] || `WorkBuddy ${accounts.length + 1}`,
				uid: typeof cred.uid === "string" ? cred.uid : "",
				domain: typeof cred.domain === "string" ? cred.domain : "",
				nickname,
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
				source: "migrated"
			});
		}
		registry = { version: 1, accounts };
		await saveRegistry();
	}

	async function init() {
		await fs.mkdir(config.dataDir, { recursive: true, mode: 0o700 });
		await fs.mkdir(config.credentialsDir, { recursive: true, mode: 0o700 });
		let loadedAccounts = null;
		try {
			loadedAccounts = await readJsonFile(fs, config.accountsFile, "无法读取 WorkBuddy 账号列表");
		} catch (error) {
			if (!error || error.code !== "ENOENT") {
				logger.warn?.(`workbuddy: accounts file needs reinitialization: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
		if (loadedAccounts && typeof loadedAccounts === "object" && Array.isArray(loadedAccounts.accounts)) {
			registry = {
				version: 1,
				accounts: loadedAccounts.accounts.filter(
					(account) =>
						account &&
						typeof account === "object" &&
						typeof account.id === "string" &&
						ACCOUNT_ID_PATTERN.test(account.id)
				)
			};
		} else {
			await migrateLegacyAccounts();
		}
		try {
			const loadedState = await readJsonFile(fs, config.stateFile, "无法读取 WorkBuddy 签到状态");
			if (loadedState && typeof loadedState === "object" && loadedState.accounts && typeof loadedState.accounts === "object") {
				state = { version: 1, accounts: { ...loadedState.accounts } };
			}
		} catch (error) {
			if (!error || error.code !== "ENOENT") {
				logger.warn?.(`workbuddy: state file ignored: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
		try {
			const loadedSettings = await readJsonFile(fs, config.settingsFile, "无法读取 WorkBuddy 显示设置");
			if (loadedSettings && typeof loadedSettings === "object" && loadedSettings.sidebar && typeof loadedSettings.sidebar === "object") {
				const savedModels =
					loadedSettings.models && Array.isArray(loadedSettings.models.visible)
						? normalizeVisibleModels(loadedSettings.models.visible)
						: null;
				settings = {
					version: 1,
					sidebar: {
						enabled: loadedSettings.sidebar.enabled !== false,
						accounts:
							loadedSettings.sidebar.accounts && typeof loadedSettings.sidebar.accounts === "object"
								? { ...loadedSettings.sidebar.accounts }
								: {},
						deepseek: loadedSettings.sidebar.deepseek !== false
					},
					models: savedModels === null ? null : { visible: savedModels }
				};
			}
		} catch (error) {
			if (!error || error.code !== "ENOENT") {
				logger.warn?.(`workbuddy: settings file ignored: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
		// A batch never survives a Host restart.
		batch = null;
	}

	const ready = init();

	function findAccount(idOrAlias) {
		if (typeof idOrAlias !== "string" || idOrAlias.length === 0) return undefined;
		const byId = registry.accounts.find((account) => account.id === idOrAlias);
		if (byId) return byId;
		if (idOrAlias === "primary") return registry.accounts[0];
		if (idOrAlias === "secondary") return registry.accounts[1];
		return undefined;
	}

	let providerMeta = new Map();
	let modelRegistration = null;
	let syncRetryTimer = null;

	function providerForIndex(account, index) {
		if (index === 0) return "workbuddy";
		if (index === 1) return "workbuddy2";
		return `workbuddy-${account.id}`;
	}

	const modelAdapter = createWorkBuddyModelAdapter({
		config,
		getProviderMeta: (provider) => providerMeta.get(provider),
		getAccountById: (id) => registry.accounts.find((account) => account.id === id),
		getVisibleModels: () => visibleModels(),
		credentialPath,
		readCredentials,
		refreshCredentials,
		wait,
		logger
	});

	function syncModelRoutes() {
		if (!ctx.llm || typeof ctx.llm.registerAdapter !== "function") return;
		const nextMeta = new Map();
		const routes = [];
		for (let index = 0; index < registry.accounts.length; index += 1) {
			const account = registry.accounts[index];
			const provider = providerForIndex(account, index);
			nextMeta.set(provider, { accountId: account.id, displayName: accountLabel(account) });
			routes.push(provider);
		}
		providerMeta = nextMeta;
		try {
			if (modelRegistration === null) {
				if (routes.length === 0) return;
				modelRegistration = ctx.llm.registerAdapter(routes, modelAdapter);
			} else {
				modelRegistration.replace(routes);
			}
		} catch (error) {
			logger.warn?.(
				`workbuddy: model route registration failed: ${error instanceof Error ? error.message : String(error)}`
			);
			if (typeof ctx.timeout === "function" && syncRetryTimer === null) {
				syncRetryTimer = ctx.timeout(() => {
					syncRetryTimer = null;
					syncModelRoutes();
				}, 1000);
			}
		}
	}

	/** Tell the DSH model directory to reload each registered WorkBuddy provider's catalog. */
	function notifyModelCatalogChanged() {
		if (typeof ctx.emit !== "function") return;
		for (const provider of providerMeta.keys()) {
			try {
				ctx.emit("llm/models-updated", provider);
			} catch (error) {
				logger.warn?.(
					`workbuddy: model catalog notification failed for ${provider}: ${error instanceof Error ? error.message : String(error)}`
				);
			}
		}
	}

	async function sanitizeAccount(account) {
		let configured = false;
		try {
			const cred = await readCredentials(credentialPath(account));
			configured = typeof cred.accessToken === "string" && cred.accessToken.length > 0;
		} catch {
			configured = false;
		}
		return {
			id: account.id,
			label: accountLabel(account),
			uid: account.uid || "",
			nickname: account.nickname || "",
			domain: account.domain || "",
			createdAt: account.createdAt || null,
			updatedAt: account.updatedAt || null,
			source: account.source || "",
			credentialConfigured: configured,
			checkin: state.accounts[account.id] || null,
			running: inFlight.has(account.id)
		};
	}

	function batchSnapshot() {
		if (!batch) return null;
		return {
			running: batch.running,
			reason: batch.reason,
			total: batch.total,
			index: batch.index,
			currentAccountId: batch.currentAccountId,
			startedAt: batch.startedAt,
			finishedAt: batch.finishedAt,
			results: batch.results.map((item) => ({ ...item }))
		};
	}

	async function recordCheckinResult(account, trigger, result) {
		const now = new Date();
		const { dateKey } = zonedParts(now, config.checkinTimeZone);
		const previous = state.accounts[account.id] || {};
		const status = result.ok ? (result.skipped ? "skipped" : result.already ? "already" : "ok") : "error";
		const entry = {
			...previous,
			accountId: account.id,
			lastAttemptDate: dateKey,
			attemptedAt: now.toISOString(),
			status,
			message: result.ok ? result.message || "" : result.message || result.errorCode || "",
			credit: typeof result.credit === "number" ? result.credit : null,
			streakDays: typeof result.streakDays === "number" ? result.streakDays : null,
			cumulativeDays: typeof result.cumulativeDays === "number" ? result.cumulativeDays : null,
			serverTime: result.serverTime ?? null,
			active: result.active ?? null,
			todayCheckedIn: result.todayCheckedIn ?? null,
			lastError: result.ok ? null : result.message || result.errorCode || "checkin failed",
			updatedAt: now.toISOString()
		};
		if (result.ok) {
			entry.lastSuccessAt = now.toISOString();
			entry.lastCheckinDate = dateKey;
		}
		state.accounts[account.id] = entry;
		await saveState().catch((error) => {
			logger.warn?.(`workbuddy: could not persist check-in state: ${error instanceof Error ? error.message : String(error)}`);
		});
		await appendLog({
			accountId: account.id,
			accountLabel: accountLabel(account),
			action: "checkin",
			trigger,
			status,
			message: entry.message,
			credit: entry.credit,
			streakDays: entry.streakDays,
			cumulativeDays: entry.cumulativeDays
		});
		return { ...entry };
	}

	async function runCheckinForAccount(accountIdOrAlias, trigger) {
		await ready;
		const account = findAccount(accountIdOrAlias);
		if (!account) {
			return {
				ok: false,
				errorCode: "account-missing",
				message: "尚未接入该 WorkBuddy 账号"
			};
		}
		if (inFlight.has(account.id)) return inFlight.get(account.id);
		const task = (async () => {
			let result;
			try {
				result = await runCheckin(config, credentialPath(account), wait);
			} catch (error) {
				result = {
					ok: false,
					errorCode: "checkin-failed",
					message: error instanceof Error ? error.message : String(error)
				};
			}
			await recordCheckinResult(account, trigger, result);
			return result;
		})();
		inFlight.set(account.id, task);
		try {
			return await task;
		} finally {
			inFlight.delete(account.id);
		}
	}

	function startBatch(accountIds, reason) {
		if (batch?.running) return { started: false, busy: true, batch: batchSnapshot() };
		const ids = accountIds.slice();
		if (ids.length === 0) return { started: false, empty: true, batch: null };
		const myBatch = {
			running: true,
			reason,
			total: ids.length,
			index: 0,
			accountIds: ids,
			currentAccountId: null,
			startedAt: new Date().toISOString(),
			finishedAt: null,
			results: []
		};
		batch = myBatch;
		(async () => {
			try {
				for (let index = 0; index < ids.length; index += 1) {
					if (batch !== myBatch || !myBatch.running) break;
					myBatch.index = index;
					myBatch.currentAccountId = ids[index];
					const account = findAccount(ids[index]);
					const result = account
						? await runCheckinForAccount(account.id, reason)
						: { ok: false, errorCode: "account-missing", message: "账号已删除" };
					myBatch.results.push({
						accountId: ids[index],
						ok: Boolean(result.ok),
						status: result.ok ? (result.already ? "already" : "ok") : "error",
						message: result.message || ""
					});
					if (index < ids.length - 1) {
						await wait(config.checkinIntervalMs);
					}
				}
			} catch (error) {
				logger.warn?.(`workbuddy: batch check-in stopped: ${error instanceof Error ? error.message : String(error)}`);
			} finally {
				myBatch.running = false;
				myBatch.currentAccountId = null;
				myBatch.finishedAt = new Date().toISOString();
			}
		})();
		return { started: true, batch: batchSnapshot() };
	}

	async function tick() {
		try {
			await ready;
			if (!config.checkinEnabled || batch?.running) return;
			const now = new Date();
			const { dateKey, minutes } = zonedParts(now, config.checkinTimeZone);
			const baseMinutes = parseCheckinMinutes(config.checkinTime);
			const stepMinutes = config.checkinIntervalMs / 60_000;
			const due = [];
			let anyDue = false;
			for (let index = 0; index < registry.accounts.length; index += 1) {
				const account = registry.accounts[index];
				const accountState = state.accounts[account.id];
				if (accountState && accountState.lastAttemptDate === dateKey) continue;
				due.push(account.id);
				const dueAt = baseMinutes + index * stepMinutes;
				if (minutes >= dueAt) anyDue = true;
			}
			// Once the first account is due, run every pending account as one
			// batch so the Host guarantees the configured one-minute spacing
			// instead of independent 30s ticks firing accounts too close together.
			if (anyDue && due.length > 0) startBatch(due, "daily");
		} catch (error) {
			logger.warn?.(`workbuddy: scheduler tick failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	async function fetchDeepSeekSummary(signal) {
		const ref = config.deepseekApiKeyRef;
		let key = "";
		let resolveError = null;
		try {
			if (ctx.credentials && typeof ctx.credentials.resolve === "function") {
				const hit = await ctx.credentials.resolve(ref);
				key = typeof hit?.value === "string" ? hit.value : "";
			} else if (typeof process.env[ref] === "string") {
				key = process.env[ref];
			}
		} catch (error) {
			resolveError = error;
		}
		if (resolveError) {
			return {
				configured: false,
				errorCode: "deepseek-key-read-failed",
				error: `无法读取 DeepSeek API Key：${resolveError instanceof Error ? resolveError.message : String(resolveError)}`
			};
		}
		if (!key) {
			return {
				configured: false,
				errorCode: "deepseek-key-missing",
				error: `未配置 DeepSeek API Key（${ref}）`,
				errorDetail: ref
			};
		}
		const url = `${config.deepseekBaseURL.replace(/\/+$/, "")}${DEEPSEEK_BALANCE_PATH}`;
		try {
			const response = await fetch(url, {
				method: "GET",
				headers: { authorization: `Bearer ${key}`, accept: "application/json" },
				signal: signal ?? timeoutSignal(config.requestTimeoutMs)
			});
			const text = await response.text();
			let body = null;
			try {
				body = JSON.parse(text);
			} catch {
				body = null;
			}
			if (response.status === 401 || response.status === 403) {
				const message = body?.error?.message ?? body?.message ?? `HTTP ${response.status}`;
				throw new WorkBuddyError("deepseek-auth-failed", `DeepSeek API 鉴权失败：${message}`, message);
			}
			if (!response.ok) {
				const message = body?.error?.message ?? body?.message ?? text.slice(0, 200);
				throw new WorkBuddyError(
					"deepseek-upstream-failed",
					`DeepSeek 余额接口失败（HTTP ${response.status}）：${message}`,
					`HTTP ${response.status}: ${message}`
				);
			}
			if (body === null || typeof body !== "object" || !Array.isArray(body.balance_infos)) {
				throw new WorkBuddyError("invalid-response", "DeepSeek 余额接口未返回 balance_infos", "missing balance_infos");
			}
			return { configured: true, ...normalizeDeepSeekSummary(body) };
		} catch (error) {
			return errorRecord(true, error);
		}
	}

	async function snapshotQuota(accountId, accountConfig, force, signal) {
		let entry = quotaStates.get(accountId);
		if (!entry) {
			entry = { lastFetch: null, lastAt: 0, pending: null };
			quotaStates.set(accountId, entry);
		}
		const now = Date.now();
		if (!force && entry.lastFetch !== null && now - entry.lastAt < Math.max(config.refreshIntervalMs, 1000)) {
			return entry.lastFetch;
		}
		if (entry.pending !== null) return entry.pending;
		entry.pending = (async () => {
			const fetchedAt = new Date().toISOString();
			const provider = accountConfig.provider === "deepseek" ? "deepseek" : "workbuddy";
			const summary =
				provider === "deepseek"
					? await fetchDeepSeekSummary(signal)
					: await fetchQuotaSummary(accountConfig, accountConfig.credentialsPath, signal, wait);
			const record = { fetchedAt, [provider]: summary };
			entry.lastFetch = record;
			entry.lastAt = Date.now();
			return record;
		})();
		try {
			return await entry.pending;
		} finally {
			entry.pending = null;
		}
	}

	async function handler(endpoint, payload, signal) {
		await ready;
		switch (endpoint) {
			case "get": {
				const accountId =
					typeof payload?.account === "string" && payload.account.length > 0 ? payload.account : "primary";
				if (accountId === "deepseek") {
					const value = await snapshotQuota("deepseek", { provider: "deepseek" }, payload?.force === true, signal);
					return { ok: true, value };
				}
				const account = findAccount(accountId);
				if (!account) {
					const missing = {
						configured: false,
						errorCode: "account-missing",
						error: "尚未接入该 WorkBuddy 账号",
						errorDetail: accountId
					};
					return {
						ok: true,
						value: { fetchedAt: new Date().toISOString(), workbuddy: missing }
					};
				}
				const accountConfig = { ...config, provider: "workbuddy", credentialsPath: credentialPath(account) };
				const value = await snapshotQuota(account.id, accountConfig, payload?.force === true, signal);
				return { ok: true, value };
			}
			case "accounts": {
				const accounts = await Promise.all(registry.accounts.map((account) => sanitizeAccount(account)));
				return {
					ok: true,
					value: {
						accounts,
						batch: batchSnapshot(),
						display: displaySettings(),
						models: modelSettings(),
						config: {
							checkinEnabled: config.checkinEnabled,
							checkinTime: config.checkinTime,
							checkinIntervalMs: config.checkinIntervalMs,
							checkinTimeZone: config.checkinTimeZone
						}
					}
				};
			}
			case "displayGet": {
				return { ok: true, value: displaySettings() };
			}
			case "modelsGet": {
				return { ok: true, value: modelSettings() };
			}
			case "modelsSet": {
				const visible = normalizeVisibleModels(payload?.visible);
				if (visible === null) {
					return makeErrorEnvelope("invalid-models", "visible 必须是模型 ID 数组");
				}
				settings = { ...settings, version: 1, models: { visible } };
				await saveSettings();
				notifyModelCatalogChanged();
				return { ok: true, value: modelSettings() };
			}
			case "displaySet": {
				const sidebar = settings.sidebar;
				if (typeof payload?.sidebarEnabled === "boolean") sidebar.enabled = payload.sidebarEnabled;
				if (typeof payload?.deepseek === "boolean") sidebar.deepseek = payload.deepseek;
				if (payload?.accounts && typeof payload.accounts === "object") {
					for (const [id, value] of Object.entries(payload.accounts)) {
						if (typeof value !== "boolean") continue;
						if (!registry.accounts.some((account) => account.id === id)) continue;
						sidebar.accounts[id] = value;
					}
				}
				settings = { ...settings, version: 1, sidebar };
				await saveSettings();
				return { ok: true, value: displaySettings() };
			}
			case "checkin": {
				const accountId = typeof payload?.account === "string" ? payload.account : "";
				const result = await runCheckinForAccount(accountId, "manual");
				return { ok: true, value: { accountId, result } };
			}
			case "checkinBatch": {
				const ids =
					Array.isArray(payload?.accounts) && payload.accounts.length > 0
						? payload.accounts.filter((id) => typeof id === "string")
						: registry.accounts.map((account) => account.id);
				const started = startBatch(ids, "manual");
				if (started.busy) {
					return makeErrorEnvelope("batch-busy", "已有签到任务正在运行，请稍候", { batch: started.batch });
				}
				if (started.empty) {
					return makeErrorEnvelope("no-accounts", "尚未接入任何 WorkBuddy 账号");
				}
				return { ok: true, value: { started: true, batch: started.batch } };
			}
			case "logs": {
				const limit =
					typeof payload?.limit === "number" && Number.isFinite(payload.limit)
						? Math.min(LOG_LIMIT, Math.max(1, Math.floor(payload.limit)))
						: 100;
				return { ok: true, value: { entries: await readLogs(limit) } };
			}
			case "authStart": {
				const now = Date.now();
				for (const [id, pending] of pendingAuth) {
					if (pending.expiresAt <= now) pendingAuth.delete(id);
				}
				try {
					const started = await startAuth(config);
					const id = randomUUID().replaceAll("-", "");
					pendingAuth.set(id, {
						id,
						state: started.state,
						authUrl: started.authUrl,
						createdAt: now,
						expiresAt: now + AUTH_TTL_MS
					});
					return {
						ok: true,
						value: { authId: id, authUrl: started.authUrl, expiresAt: new Date(now + AUTH_TTL_MS).toISOString() }
					};
				} catch (error) {
					return makeErrorEnvelope(
						"auth-start-failed",
						error instanceof Error ? error.message : String(error),
						{}
					);
				}
			}
			case "authPoll": {
				const authId = typeof payload?.authId === "string" ? payload.authId : "";
				const pending = pendingAuth.get(authId);
				if (!pending) {
					return { ok: true, value: { status: "expired", message: "授权会话不存在或已过期" } };
				}
				if (Date.now() > pending.expiresAt) {
					pendingAuth.delete(authId);
					return { ok: true, value: { status: "expired", message: "授权已超时，请重新添加" } };
				}
				let polled;
				try {
					polled = await pollAuth(config, pending.state);
				} catch (error) {
					return {
						ok: true,
						value: {
							status: "pending",
							note: error instanceof Error ? error.message : String(error)
						}
					};
				}
				if (polled.status === "pending") return { ok: true, value: { status: "pending" } };
				if (polled.status !== "authorized") {
					pendingAuth.delete(authId);
					return { ok: true, value: { status: "failed", message: polled.message || "授权失败" } };
				}
				pendingAuth.delete(authId);
				const cred = polled.credentials;
				const now = new Date().toISOString();
				const existing = cred.uid
					? registry.accounts.find((account) => account.uid && account.uid === cred.uid)
					: undefined;
				let account;
				let duplicate = false;
				if (existing) {
					await saveCredentials(credentialPath(existing), cred);
					existing.nickname = cred.nickname || existing.nickname || "";
					existing.domain = cred.domain || existing.domain || "";
					existing.updatedAt = now;
					account = existing;
					duplicate = true;
				} else {
					const id = `wb-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
					account = {
						id,
						label: cred.nickname || `WorkBuddy ${registry.accounts.length + 1}`,
						uid: cred.uid || "",
						domain: cred.domain || "",
						nickname: cred.nickname || "",
						createdAt: now,
						updatedAt: now,
						source: "device-auth"
					};
					await saveCredentials(credentialPath(account), cred);
					registry.accounts.push(account);
				}
				await saveRegistry();
				syncModelRoutes();
				await appendLog({
					accountId: account.id,
					accountLabel: accountLabel(account),
					action: "auth",
					status: "ok",
					message: duplicate ? "账号已存在，已更新授权" : "已添加 WorkBuddy 账号"
				});
				return {
					ok: true,
					value: { status: "authorized", duplicate, account: await sanitizeAccount(account) }
				};
			}
			case "authCancel": {
				if (typeof payload?.authId === "string") pendingAuth.delete(payload.authId);
				return { ok: true, value: { cancelled: true } };
			}
			case "renameAccount": {
				const accountId = typeof payload?.id === "string" ? payload.id : "";
				const account = registry.accounts.find((candidate) => candidate.id === accountId);
				if (!account) return makeErrorEnvelope("account-missing", "未找到该 WorkBuddy 账号");
				const label = typeof payload?.label === "string" ? payload.label.trim() : "";
				if (label.length === 0) return makeErrorEnvelope("invalid-label", "账号名称不能为空");
				if (/[\u0000-\u001f\u007f]/.test(label)) return makeErrorEnvelope("invalid-label", "账号名称不能包含控制字符");
				if (Array.from(label).length > 40) return makeErrorEnvelope("invalid-label", "账号名称不能超过 40 个字符");
				account.label = label;
				account.updatedAt = new Date().toISOString();
				await saveRegistry();
				syncModelRoutes();
				await appendLog({
					accountId: account.id,
					accountLabel: accountLabel(account),
					action: "rename",
					status: "ok",
					message: `账号已改名为 ${label}`
				});
				return { ok: true, value: { account: await sanitizeAccount(account) } };
			}
			case "removeAccount": {
				const accountId = typeof payload?.id === "string" ? payload.id : "";
				const index = registry.accounts.findIndex((account) => account.id === accountId);
				if (index < 0) return makeErrorEnvelope("account-missing", "未找到该 WorkBuddy 账号");
				const [account] = registry.accounts.splice(index, 1);
				await saveRegistry();
				syncModelRoutes();
				const file = path.resolve(credentialPath(account));
				const dir = path.resolve(config.credentialsDir) + path.sep;
				if (file.startsWith(dir)) await fs.unlink(file).catch(() => {});
				if (state.accounts[account.id]) {
					delete state.accounts[account.id];
					await saveState().catch(() => {});
				}
				if (settings.sidebar.accounts && account.id in settings.sidebar.accounts) {
					delete settings.sidebar.accounts[account.id];
					await saveSettings().catch(() => {});
				}
				await appendLog({
					accountId: account.id,
					accountLabel: accountLabel(account),
					action: "account",
					status: "ok",
					message: "已删除账号"
				});
				return { ok: true, value: { removed: account.id } };
			}
			default:
				return makeErrorEnvelope("unknown-endpoint", `dsh-workbuddy-quota: 未知端点 ${endpoint}`);
		}
	}

	return {
		ready,
		handler,
		startBatch,
		tick,
		runCheckinForAccount,
		findAccount,
		syncModelRoutes,
		batchSnapshot,
		config
	};
}

/** Mount the `/api/workbuddy-quota` exact Fetch route and the in-Host scheduler. */
function apply(ctx, config) {
	const resolved = resolveConfig(config);
	const runtime = createRuntime(ctx, resolved);
	const register = () =>
		ctx.connection.fetch.register({
			path: RPC_PATH,
			methods: ["POST"],
			requestBody: "buffered",
			fetch: async (request) => {
				const rejection =
					typeof ctx.connection.requestRejection === "function"
						? ctx.connection.requestRejection(request)
						: void 0;
				if (rejection !== void 0) {
					return new Response(rejection === 401 ? "unauthorized" : "forbidden", { status: rejection });
				}
				let envelope = null;
				try {
					envelope = await request.json();
				} catch {
					envelope = null;
				}
				if (
					envelope === null ||
					typeof envelope !== "object" ||
					envelope.type !== "client-request" ||
					typeof envelope.method !== "string"
				) {
					return Response.json(
						{
							type: "server-response",
							rpcId: "workbuddy-quota-invalid",
							result: makeErrorEnvelope("workbuddy-quota/bad-request", "invalid request envelope")
						},
						{ status: 400 }
					);
				}
				const rpcId = typeof envelope.rpcId === "string" ? envelope.rpcId : "workbuddy-quota-unknown";
				const endpoint = envelope.method;
				const payload = envelope.payload !== void 0 && envelope.payload !== null ? envelope.payload : {};
				let result;
				try {
					result = await runtime.handler(endpoint, payload, request.signal);
				} catch (error) {
					result = makeErrorEnvelope(
						"workbuddy-quota/internal",
						error instanceof Error ? error.message : String(error)
					);
				}
				return Response.json({ type: "server-response", rpcId, result });
			}
		});
	if (typeof ctx.effect === "function") {
		ctx.effect(register, "workbuddy: rpc route");
	} else {
		register();
	}

	runtime.ready
		.then(() => {
			runtime.syncModelRoutes();
		})
		.catch((error) => {
			ctx.logger?.warn?.(
				`workbuddy: model init failed: ${error instanceof Error ? error.message : String(error)}`
			);
		});

	if (typeof ctx.interval === "function") {
		ctx.effect(() => {
			let disposed = false;
			runtime.ready
				.then(() => {
					if (disposed) return;
					ctx.interval(() => {
						void runtime.tick();
					}, CHECKIN_TICK_MS);
					if (typeof ctx.timeout === "function") {
						ctx.timeout(() => {
							void runtime.tick();
						}, 1_500);
					} else {
						void runtime.tick();
					}
				})
				.catch((error) => {
					ctx.logger?.warn?.(
						`workbuddy: scheduler init failed: ${error instanceof Error ? error.message : String(error)}`
					);
				});
			return () => {
				disposed = true;
			};
		}, "workbuddy: checkin scheduler");
	}
}

export { apply, inject, name };
