/**
 * WorkBuddy upstream calls used by the Host half:
 *   - billing summary (credits)
 *   - daily check-in status/claim
 *   - device authorization start/poll
 *   - rotating access/refresh token refresh with an inter-process lock
 */
import { promises as fs } from "node:fs";
import { randomUUID } from "node:crypto";
import {
	WorkBuddyError,
	decodeExp,
	errorRecord,
	findObject,
	formatCredits,
	formatMoney,
	jwtPayload,
	originOf,
	readJsonFile,
	roundTo,
	timeoutSignal,
	toNumber,
	writeJsonAtomic
} from "./util.js";

const SUMMARY_PATH = "/billing/meter/get-user-resource-summary";
const CHECKIN_STATUS_PATH = "/billing/meter/checkin-activity-status";
const CHECKIN_DAILY_PATH = "/billing/meter/daily-checkin";
const AUTH_PLATFORM = "workbuddy";
const AUTH_UA = "WorkBuddy/5.5.6";

/** Read the WorkBuddy credentials JSON with stable error codes. */
export async function readCredentials(credentialsPath) {
	let text;
	try {
		text = await fs.readFile(credentialsPath, "utf8");
	} catch (error) {
		if (error && error.code === "ENOENT") {
			throw new WorkBuddyError("credentials-missing", `凭证文件不存在：${credentialsPath}`, credentialsPath);
		}
		throw new WorkBuddyError(
			"credentials-read-failed",
			`无法读取凭证文件：${error instanceof Error ? error.message : String(error)}`,
			error instanceof Error ? error.message : String(error)
		);
	}
	let data;
	try {
		data = JSON.parse(text);
	} catch {
		throw new WorkBuddyError("credentials-invalid", `凭证文件不是有效的 JSON：${credentialsPath}`, credentialsPath);
	}
	if (data === null || typeof data !== "object" || Array.isArray(data)) {
		throw new WorkBuddyError("credentials-invalid", `凭证文件格式无效：${credentialsPath}`, credentialsPath);
	}
	return data;
}

/** Persist a credentials record atomically with 0600 permissions. */
export async function saveCredentials(credentialsPath, credentials) {
	await writeJsonAtomic(fs, credentialsPath, credentials, 0o600);
}

export function buildApiHeaders(cred, baseURL) {
	const origin = originOf(baseURL);
	let domain = typeof cred.domain === "string" && cred.domain.length > 0 ? cred.domain : "";
	if (domain === "") {
		try {
			domain = new URL(baseURL).hostname;
		} catch {
			domain = "www.workbuddy.cn";
		}
	}
	return {
		authorization: `Bearer ${cred.accessToken}`,
		"x-user-id": typeof cred.uid === "string" ? cred.uid : "",
		"x-domain": domain,
		"x-codebuddy-request": "1",
		"x-product": "SaaS",
		"x-no-enterprise-id": "1",
		"x-request-id": randomUUID().replaceAll("-", ""),
		"content-type": "application/json",
		accept: "application/json, text/plain, */*",
		"x-requested-with": "XMLHttpRequest",
		"accept-language": "zh-CN",
		"user-agent": "WorkBuddy/5.5.6",
		origin,
		referer: `${origin}/`
	};
}

async function postWorkBuddy(cred, path, config, signal) {
	const url = `${config.baseURL.replace(/\/+$/, "")}${path}`;
	const response = await fetch(url, {
		method: "POST",
		headers: buildApiHeaders(cred, config.baseURL),
		body: "{}",
		signal: signal ?? timeoutSignal(config.requestTimeoutMs)
	});
	const text = await response.text();
	let body = null;
	try {
		body = JSON.parse(text);
	} catch {
		body = null;
	}
	return { http: response.status, ok: response.ok, body, text: text.slice(0, 500) };
}

function normalizeSummary(data) {
	const packages = Array.isArray(data?.Packages)
		? data.Packages.map((item) => {
				const total = toNumber(item?.CycleTotalCapacity);
				const remain = toNumber(item?.CycleRemainCapacity);
				const used = toNumber(item?.CycleUsedCapacity);
				return {
					code: typeof item?.PackageCode === "string" ? item.PackageCode : "",
					total: roundTo(total, 4),
					remain: roundTo(remain, 4),
					used: roundTo(used, 4),
					unit: typeof item?.CapacityUnit === "string" ? item.CapacityUnit : "credits"
				};
			})
		: [];

	let total = 0;
	let used = 0;
	let packageRemain = 0;
	for (const item of packages) {
		total += item.total;
		used += item.used;
		packageRemain += item.remain;
	}
	const hasTotalCredits = data && data.TotalCredits !== undefined && data.TotalCredits !== null;
	const remaining = hasTotalCredits ? toNumber(data.TotalCredits) : packageRemain;

	const groups = Array.isArray(data?.CreditGroups)
		? data.CreditGroups.map((group) => {
				const groupTotal = toNumber(group?.CycleTotalCapacity);
				const groupRemain = toNumber(group?.CycleRemainCapacity);
				const groupUsed = toNumber(group?.CycleUsedCapacity);
				return {
					kind: typeof group?.Kind === "string" ? group.Kind : "",
					name: typeof group?.Name === "string" ? group.Name : "",
					total: roundTo(groupTotal, 4),
					remain: roundTo(groupRemain, 4),
					used: roundTo(groupUsed, 4),
					totalText: formatCredits(groupTotal),
					remainText: formatCredits(groupRemain),
					usedText: formatCredits(groupUsed)
				};
			})
		: [];

	return {
		remaining: roundTo(remaining, 4),
		remainingText: formatCredits(remaining),
		total: roundTo(total, 4),
		totalText: formatCredits(total),
		used: roundTo(used, 4),
		usedText: formatCredits(used),
		plan: typeof data?.SubscriptionPackageName === "string" ? data.SubscriptionPackageName : "",
		paid: Boolean(data?.IsPaidUser),
		packages,
		groups: groups.filter((group) => group.total > 0 || group.remain > 0)
	};
}

/** Authenticated WorkBuddy billing summary request for one credentials record. */
async function fetchSummary(cred, config, signal) {
	const response = await postWorkBuddy(cred, SUMMARY_PATH, config, signal);
	const { http, body, text } = response;
	if (http === 401 || http === 403 || body?.code === 401 || body?.code === 403) {
		const message = body?.msg ?? body?.message ?? `HTTP ${http}`;
		const error = new WorkBuddyError("auth-failed", `WorkBuddy 积分接口鉴权失败：${message}`, message);
		error.auth = true;
		throw error;
	}
	if (body === null) {
		throw new WorkBuddyError(
			"invalid-response",
			`WorkBuddy 积分接口返回了非 JSON 响应（HTTP ${http}）`,
			`HTTP ${http}`
		);
	}
	if (http < 200 || http >= 300) {
		const message = body?.msg ?? body?.message ?? text.slice(0, 200);
		throw new WorkBuddyError(
			"upstream-failed",
			`WorkBuddy 积分接口失败（HTTP ${http}）：${message}`,
			`HTTP ${http}: ${message}`
		);
	}
	if (body.code !== undefined && body.code !== 0 && !body?.data) {
		const message = body?.msg ?? JSON.stringify(body);
		throw new WorkBuddyError("upstream-failed", `WorkBuddy 积分接口返回异常：${message}`, message);
	}
	if (body.data === null || typeof body?.data !== "object") {
		throw new WorkBuddyError("invalid-response", "WorkBuddy 积分接口未返回 data", "missing data");
	}
	return normalizeSummary(body.data);
}

/**
 * Rotate the WorkBuddy access/refresh pair once and atomically persist it.
 * A sibling lock file serializes refreshes for the same credential file, and
 * the file is replaced atomically. If the file already rotated while waiting,
 * its fresh credentials are reused instead of rotating again.
 */
export async function refreshCredentials(config, credentialsPath, staleAccessToken, wait) {
	const lockPath = `${credentialsPath}.lock`;
	const deadline = Date.now() + 5_000;
	let lockHandle = null;
	const pause =
		typeof wait === "function" ? wait : (ms) => new Promise((resolve) => setTimeout(resolve, ms));
	while (lockHandle === null) {
		try {
			lockHandle = await fs.open(lockPath, "wx", 0o600);
		} catch (error) {
			if (!error || error.code !== "EEXIST") {
				throw new WorkBuddyError(
					"token-refresh-failed",
					`无法创建凭证刷新锁：${error instanceof Error ? error.message : String(error)}`
				);
			}
			if (Date.now() > deadline) {
				const latest = await readCredentials(credentialsPath);
				if (latest.accessToken && latest.accessToken !== staleAccessToken) return latest;
				throw new WorkBuddyError("token-refresh-failed", "等待凭证刷新锁超时");
			}
			await pause(150);
		}
	}

	let tmpPath = null;
	try {
		const cred = await readCredentials(credentialsPath);
		if (cred.accessToken && cred.accessToken !== staleAccessToken) return cred;
		if (typeof cred.refreshToken !== "string" || cred.refreshToken.length === 0) {
			throw new WorkBuddyError("credentials-missing-token", "WorkBuddy 凭证缺少 refreshToken");
		}
		const domain =
			typeof cred.domain === "string" && cred.domain.length > 0
				? cred.domain
				: (() => {
						try {
							return new URL(config.baseURL).hostname;
						} catch {
							return "www.workbuddy.cn";
						}
					})();
		const response = await fetch(config.refreshURL, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				accept: "application/json",
				"x-requested-with": "XMLHttpRequest",
				"user-agent": "WorkBuddy/5.5.6 WorkBuddy/5.5.6 CLI/2.137.1",
				origin: "https://codebuddy.cn",
				referer: "https://codebuddy.cn/",
				"x-refresh-token": cred.refreshToken,
				"x-auth-refresh-source": "workbuddy",
				"x-user-id": typeof cred.uid === "string" ? cred.uid : "",
				"x-domain": domain,
				"x-codebuddy-request": "1"
			},
			body: "{}",
			signal: timeoutSignal(config.requestTimeoutMs)
		});
		const text = await response.text();
		let body = null;
		try {
			body = JSON.parse(text);
		} catch {
			body = null;
		}
		const candidates = [body?.data?.data, body?.data, body];
		const nextTokens = candidates.find(
			(candidate) =>
				candidate !== null &&
				typeof candidate === "object" &&
				typeof candidate.accessToken === "string" &&
				typeof candidate.refreshToken === "string"
		);
		if (!nextTokens) {
			const detail = body?.msg ?? body?.message ?? text.slice(0, 160);
			throw new WorkBuddyError(
				"token-refresh-failed",
				`WorkBuddy 令牌续期失败（HTTP ${response.status}）：${detail}`,
				detail
			);
		}
		const updated = {
			...cred,
			accessToken: nextTokens.accessToken,
			refreshToken: nextTokens.refreshToken,
			accessExp: decodeExp(nextTokens.accessToken) ?? cred.accessExp ?? null,
			refreshExp: decodeExp(nextTokens.refreshToken) ?? cred.refreshExp ?? null,
			lastRefreshAt: new Date().toISOString()
		};
		tmpPath = `${credentialsPath}.tmp-${process.pid}-${Date.now()}`;
		await fs.writeFile(tmpPath, JSON.stringify(updated, null, 2), { mode: 0o600 });
		await fs.chmod(tmpPath, 0o600).catch(() => {});
		await fs.rename(tmpPath, credentialsPath);
		tmpPath = null;
		return updated;
	} finally {
		if (tmpPath !== null) {
			await fs.unlink(tmpPath).catch(() => {});
		}
		await lockHandle.close().catch(() => {});
		await fs.unlink(lockPath).catch(() => {});
	}
}

/** Fetch the normalized billing summary for a credentials file. */
export async function fetchQuotaSummary(config, credentialsPath, signal, wait) {
	let cred;
	try {
		cred = await readCredentials(credentialsPath);
	} catch (error) {
		return errorRecord(false, error);
	}
	if (typeof cred.accessToken !== "string" || cred.accessToken.length === 0) {
		return {
			configured: false,
			errorCode: "credentials-missing-token",
			error: "WorkBuddy 凭证缺少 accessToken"
		};
	}

	const request = (current) => fetchSummary(current, config, signal);
	try {
		try {
			const summary = await request(cred);
			return { configured: true, ...summary };
		} catch (error) {
			if (!error || error.auth !== true) throw error;
			let refreshed;
			try {
				refreshed = await refreshCredentials(config, credentialsPath, cred.accessToken, wait);
			} catch (refreshError) {
				const message = refreshError instanceof Error ? refreshError.message : String(refreshError);
				const code =
					refreshError instanceof WorkBuddyError &&
					typeof refreshError.code === "string" &&
					refreshError.code.startsWith("credentials-")
						? refreshError.code
						: "token-refresh-failed";
				throw new WorkBuddyError(
					code,
					`WorkBuddy 凭证已失效，令牌续期失败：${message}`,
					refreshError instanceof WorkBuddyError ? refreshError.detail : undefined
				);
			}
			const summary = await request(refreshed);
			return { configured: true, ...summary };
		}
	} catch (error) {
		return errorRecord(true, error);
	}
}

/** Call one WorkBuddy billing API endpoint with one auth-refresh retry. */
async function withAuthRetry(fn, cred, config, credentialsPath, wait) {
	let current = cred;
	let result = await fn(current);
	let refreshedOnce = false;
	if ((result.http === 401 || result.http === 403) && !refreshedOnce) {
		try {
			current = await refreshCredentials(config, credentialsPath, cred.accessToken, wait);
			refreshedOnce = true;
			result = await fn(current);
		} catch {
			// Leave the auth response for the caller to classify.
		}
	}
	return result;
}

function checkinError(code, message, detail) {
	return { ok: false, errorCode: code, message, detail };
}

/**
 * Run one WorkBuddy daily check-in for a credentials file.
 * The upstream endpoint is idempotent: an already claimed day is reported as success.
 */
export async function runCheckin(config, credentialsPath, wait) {
	let cred;
	try {
		cred = await readCredentials(credentialsPath);
	} catch (error) {
		return checkinError(
			error instanceof WorkBuddyError ? error.code : "credentials-read-failed",
			error instanceof Error ? error.message : String(error)
		);
	}
	if (typeof cred.accessToken !== "string" || cred.accessToken.length === 0) {
		return checkinError("credentials-missing-token", "WorkBuddy 凭证缺少 accessToken");
	}

	// Refresh proactively when the access token expires within 7 days.
	const accessExp = typeof cred.accessExp === "number" ? cred.accessExp : decodeExp(cred.accessToken);
	if (accessExp && accessExp * 1000 - Date.now() < 7 * 86400e3) {
		try {
			cred = await refreshCredentials(config, credentialsPath, cred.accessToken, wait);
		} catch (error) {
			return checkinError(
				error instanceof WorkBuddyError ? error.code : "token-refresh-failed",
				`WorkBuddy 令牌续期失败：${error instanceof Error ? error.message : String(error)}`,
				error instanceof WorkBuddyError ? error.detail : undefined
			);
		}
	}

	const status = await withAuthRetry(
		(current) => postWorkBuddy(current, CHECKIN_STATUS_PATH, config),
		cred,
		config,
		credentialsPath,
		wait
	);
	if (status.http !== 200 || status.body?.code !== 0 || !status.body?.data) {
		return checkinError(
			"checkin-status-failed",
			`WorkBuddy 签到状态查询失败（HTTP ${status.http}，code=${status.body?.code ?? "?"}）`,
			status.body?.msg ?? status.text
		);
	}
	const data = status.body.data;
	const base = {
		ok: true,
		active: Boolean(data.active),
		todayCheckedIn: Boolean(data.today_checked_in),
		streakDays: typeof data.streak_days === "number" ? data.streak_days : null,
		dailyCredit: typeof data.daily_credit === "number" ? data.daily_credit : null,
		endTime: typeof data.end_time === "string" ? data.end_time : null
	};
	if (!data.active) {
		return { ...base, skipped: true, already: false, message: "活动未开启，跳过签到" };
	}
	if (data.today_checked_in) {
		return { ...base, skipped: false, already: true, message: "今日已签到" };
	}

	const claim = await withAuthRetry(
		(current) => postWorkBuddy(current, CHECKIN_DAILY_PATH, config),
		cred,
		config,
		credentialsPath,
		wait
	);
	const claimData = claim.body?.data;
	const already = claim.body?.code === 10001 || claimData?.error_code === "already_claimed";
	if (claim.http === 200 && claim.body?.code === 0 && claimData?.credit != null) {
		return {
			...base,
			skipped: false,
			already: false,
			todayCheckedIn: true,
			credit: toNumber(claimData.credit),
			streakDays: typeof claimData.streak_days === "number" ? claimData.streak_days : base.streakDays,
			cumulativeDays:
				typeof claimData.cumulative_days === "number" ? claimData.cumulative_days : null,
			serverTime: typeof claimData.server_time === "string" ? claimData.server_time : null,
			message: `+${claimData.credit} 积分，连续 ${claimData.streak_days ?? "?"} 天`
		};
	}
	if (already) {
		return {
			...base,
			skipped: false,
			already: true,
			todayCheckedIn: true,
			message: "今日已签到"
		};
	}
	return checkinError(
		"checkin-failed",
		`WorkBuddy 签到失败（HTTP ${claim.http}，code=${claim.body?.code ?? "?"}）`,
		claim.body?.msg ?? claim.text
	);
}

/** Start one WorkBuddy device authorization state. */
export async function startAuth(config) {
	const base = (config.authBaseURL ?? "https://copilot.tencent.com").replace(/\/+$/, "");
	const response = await fetch(`${base}/v2/plugin/auth/state?platform=${AUTH_PLATFORM}`, {
		method: "POST",
		headers: {
			"content-type": "application/json",
			accept: "application/json",
			"x-requested-with": "XMLHttpRequest",
			"user-agent": AUTH_UA
		},
		body: "{}",
		signal: timeoutSignal(config.requestTimeoutMs)
	});
	const text = await response.text();
	let body = null;
	try {
		body = JSON.parse(text);
	} catch {
		body = null;
	}
	if (!body?.data?.state || !body?.data?.authUrl) {
		throw new WorkBuddyError(
			"auth-start-failed",
			`创建 WorkBuddy 授权失败：${body?.msg ?? text.slice(0, 200)}`
		);
	}
	return { state: body.data.state, authUrl: body.data.authUrl };
}

/** Poll one WorkBuddy device authorization state. */
export async function pollAuth(config, state) {
	const base = (config.authBaseURL ?? "https://copilot.tencent.com").replace(/\/+$/, "");
	const response = await fetch(`${base}/v2/plugin/auth/token?state=${encodeURIComponent(state)}`, {
		headers: {
			accept: "application/json",
			"x-requested-with": "XMLHttpRequest",
			"user-agent": AUTH_UA,
			"x-no-authorization": "true",
			"x-no-user-id": "true",
			"x-no-enterprise-id": "true",
			"x-no-department-info": "true"
		},
		signal: timeoutSignal(config.requestTimeoutMs)
	});
	const text = await response.text();
	let body = null;
	try {
		body = JSON.parse(text);
	} catch {
		body = null;
	}
	if (body && (body.code === 11217 || /login ing/i.test(body.msg || ""))) {
		return { status: "pending" };
	}
	if (body?.code !== 0) {
		return {
			status: "failed",
			message: `WorkBuddy 授权失败：${body?.msg ?? body?.message ?? text.slice(0, 160)}`
		};
	}
	const token = findObject(body, (obj) => (obj.accessToken || obj.access_token) && (obj.refreshToken || obj.refresh_token));
	if (!token) return { status: "pending" };
	const accessToken = token.accessToken || token.access_token;
	const refreshToken = token.refreshToken || token.refresh_token;
	const at = jwtPayload(accessToken);
	const rt = jwtPayload(refreshToken);
	const uid = String(token.userId || token.uid || token.user?.uid || token.user?.id || at.sub || "");
	const domain = token.domain || at.domain || "www.workbuddy.cn";
	const credentials = {
		accessToken,
		refreshToken,
		tokenType: token.tokenType || token.token_type || "Bearer",
		scope: token.scope || "",
		sessionState: token.sessionState || token.session_state || "",
		domain,
		uid,
		enterpriseId: token.enterpriseId || token.enterprise_id || "",
		nickname: token.nickname || token.user?.nickname || "",
		obtainedAt: new Date().toISOString(),
		accessExp: typeof at.exp === "number" ? at.exp : null,
		refreshExp: typeof rt.exp === "number" ? rt.exp : null,
		source: "plugin-device-auth"
	};
	return { status: "authorized", credentials };
}

export function normalizeDeepSeekSummary(data) {
	const balances = Array.isArray(data?.balance_infos)
		? data.balance_infos.map((item) => {
				const currency = typeof item?.currency === "string" && item.currency.length > 0 ? item.currency : "CNY";
				const total = toNumber(item?.total_balance);
				const granted = toNumber(item?.granted_balance);
				const toppedUp = toNumber(item?.topped_up_balance);
				return {
					currency,
					total: roundTo(total, 2),
					totalText: formatMoney(total, currency),
					granted: roundTo(granted, 2),
					grantedText: formatMoney(granted, currency),
					toppedUp: roundTo(toppedUp, 2),
					toppedUpText: formatMoney(toppedUp, currency)
				};
			})
		: [];
	const primary = balances.find((item) => item.currency === "CNY") || balances[0] || null;
	const currency = primary?.currency || "CNY";
	const total = primary?.total ?? 0;
	return {
		isAvailable: data?.is_available !== false,
		currency,
		balances,
		remaining: total,
		remainingText: primary?.totalText ?? formatMoney(0, currency),
		total,
		totalText: primary?.totalText ?? formatMoney(0, currency),
		granted: primary?.granted ?? 0,
		grantedText: primary?.grantedText ?? formatMoney(0, currency),
		toppedUp: primary?.toppedUp ?? 0,
		toppedUpText: primary?.toppedUpText ?? formatMoney(0, currency)
	};
}
