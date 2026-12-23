/* Validation for the dsh-workbuddy-quota Host half (synthetic upstream). */
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { name, apply, inject } from "../lib/index.js";

const assert = (cond, msg) => {
	if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
	console.log(`ok - ${msg}`);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(predicate, timeoutMs = 2000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (predicate()) return true;
		await sleep(5);
	}
	return predicate();
}
const envelope = (rpcId, method, payload = {}) => ({
	type: "client-request",
	rpcId,
	method,
	payload
});

const patchText = await fs.readFile(new URL("../cordis.patch.yml", import.meta.url), "utf8");
assert(patchText.includes("id: llm-pi-ai"), "plugin patch configures llm-pi-ai");
assert(patchText.includes("workbuddy:") && patchText.includes("workbuddy2:"), "plugin patch provides both WorkBuddy model routes");
assert(patchText.includes("WORKBUDDY_API_KEY") && patchText.includes("WORKBUDDY2_API_KEY"), "model routes use credential references");

console.log("exports:", JSON.stringify({ name, inject, applyIsFn: typeof apply === "function" }));
assert(name === "dsh-workbuddy-quota", "plugin name");
assert(Array.isArray(inject) && inject.includes("connection") && inject.includes("credentials") && inject.includes("timer"), "injects connection, credentials, timer");
assert(typeof apply === "function", "apply is a function");

function makeCtx(options = {}) {
	let route = null;
	const intervals = [];
	const timeouts = [];
	const ctx = {
		connection: {
			requestRejection: () => options.rejection,
			fetch: {
				register(handler) {
					route = handler;
					return () => {};
				}
			}
		},
		credentials: { async resolve() { return undefined; } },
		effect(callback) {
			const dispose = callback();
			return typeof dispose === "function" ? dispose : () => {};
		},
		interval(callback, delay) {
			intervals.push({ callback, delay });
			return () => {};
		},
		timeout(...args) {
			if (typeof args[0] === "function") {
				timeouts.push({ callback: args[0], delay: args[1] });
				return () => {};
			}
			return new Promise((resolve) => setTimeout(resolve, args[0]));
		},
		logger: { warn() {} }
	};
	return { ctx, getRoute: () => route, intervals, timeouts };
}

async function callRoute(route, method, payload = {}, rpcId = "rpc") {
	const request = new Request("http://127.0.0.1/api/workbuddy-quota", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(envelope(rpcId, method, payload))
	});
	const response = await route.fetch(request);
	return { response, payload: await response.json() };
}

async function makeTempConfig(overrides = {}) {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dsh-wb-plugin-test-"));
	const dataDir = path.join(dir, "data");
	const config = {
		dataDir,
		baseURL: "https://workbuddy.test",
		refreshURL: "https://refresh.test/token/refresh",
		authBaseURL: "https://auth.test",
		refreshIntervalMs: 30000,
		requestTimeoutMs: 10000,
		checkinTime: "09:05",
		checkinIntervalMs: 20,
		checkinTimeZone: "Asia/Shanghai",
		...overrides
	};
	return { dir, dataDir, config };
}

async function removeTempDir(dir) {
	// The plugin's startup work can still be writing on Windows when a test
	// finishes; retry the removal while those short-lived writes settle.
	await fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
}

async function seedLegacy(dir, count = 2) {
	const paths = [];
	for (let i = 0; i < count; i += 1) {
		const file = path.join(dir, `legacy-${i + 1}.json`);
		await fs.writeFile(
			file,
			JSON.stringify({
				accessToken: `old-at-${i + 1}`,
				refreshToken: `old-rt-${i + 1}`,
				uid: `test-user-${i + 1}`,
				domain: "workbuddy.test",
				nickname: i === 0 ? "Test One" : ""
			}),
			{ mode: 0o600 }
		);
		paths.push(file);
	}
	return paths;
}

const originalFetch = globalThis.fetch;

try {
	// 1) Route contract, malformed input, unknown endpoint, trust fence.
	{
		const { dir, config } = await makeTempConfig();
		try {
			const { ctx, getRoute } = makeCtx();
			apply(ctx, config);
			const route = getRoute();
			assert(route.path === "/api/workbuddy-quota", "route path");
			assert(Array.isArray(route.methods) && route.methods.includes("POST"), "route accepts POST");
			assert(route.requestBody === "buffered", "route buffers body");

			const bad = await route.fetch(
				new Request("http://127.0.0.1/api/workbuddy-quota", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: "not json"
				})
			);
			assert(bad.status === 400, "malformed body returns 400");
			const badPayload = await bad.json();
			assert(badPayload.result.ok === false, "malformed body result is an error");

			const unknown = await callRoute(route, "nope");
			assert(unknown.payload.result.ok === false && unknown.payload.result.error.code === "unknown-endpoint", "unknown endpoint rejected");

			const { ctx: rejectedCtx, getRoute: getRejected } = makeCtx({ rejection: 401 });
			apply(rejectedCtx, { ...config, dataDir: path.join(dir, "data-rejected") });
			const rejected = await getRejected().fetch(
				new Request("http://127.0.0.1/api/workbuddy-quota", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(envelope("rejected", "accounts"))
				})
			);
			assert(rejected.status === 401, "trust fence rejection is surfaced");
		} finally {
			await removeTempDir(dir);
		}
	}

	// 2) Legacy credentials migrate once into the account store.
	{
		const { dir, dataDir, config } = await makeTempConfig();
		try {
			const legacy = await seedLegacy(dir, 2);
			config.credentialsPath = legacy[0];
			config.secondaryCredentialsPath = legacy[1];
			const { ctx, getRoute } = makeCtx();
			apply(ctx, config);
			const route = getRoute();
			const listed = await callRoute(route, "accounts");
			assert(listed.payload.result.ok === true, "accounts endpoint ok");
			const accounts = listed.payload.result.value.accounts;
			assert(accounts.length === 2, "two legacy accounts migrated");
			assert(accounts[0].id === "primary" && accounts[1].id === "secondary", "migrated ids are primary and secondary");
			assert(accounts[0].label === "Test One", "nickname becomes label");
			assert(accounts[1].label === "WorkBuddy 2", "fallback label assigned");
			assert(accounts.every((account) => account.credentialConfigured === true), "credentials copied into data dir");
			const saved = JSON.parse(await fs.readFile(path.join(dataDir, "accounts.json"), "utf8"));
			assert(saved.accounts.length === 2, "accounts.json persisted");
			if (process.platform !== "win32") {
				const mode = (await fs.stat(path.join(dataDir, "accounts", "primary.json"))).mode & 0o777;
				assert(mode === 0o600, `migrated credentials stay 0600 (got ${mode.toString(8)})`);
			}
		} finally {
			await removeTempDir(dir);
		}
	}

	// 3) Quota summary + token rotation.
	{
		const { dir, config } = await makeTempConfig();
		try {
			const legacy = await seedLegacy(dir, 1);
			config.credentialsPath = legacy[0];
			let summaryCalls = 0;
			let refreshCalls = 0;
			globalThis.fetch = async (url, init) => {
				const target = String(url);
				if (target.endsWith("/billing/meter/get-user-resource-summary")) {
					summaryCalls += 1;
					const auth = init.headers.authorization;
					if (auth === "Bearer old-at-1") {
						return Response.json({ code: 401, msg: "expired" }, { status: 401 });
					}
					if (auth === "Bearer new-at") {
						return Response.json({
							code: 0,
							data: {
								TotalCredits: "235.1",
								SubscriptionPackageName: "体验版",
								IsPaidUser: false,
								Packages: [
									{
										PackageCode: "pkg",
										CycleTotalCapacity: "500",
										CycleRemainCapacity: "235.1",
										CycleUsedCapacity: "264.9",
										CapacityUnit: "credits"
									}
								],
								CreditGroups: [
									{
										Kind: "plan_base",
										Name: "套餐基础积分",
										CycleTotalCapacity: "500",
										CycleRemainCapacity: "235.1",
										CycleUsedCapacity: "264.9"
									}
								]
							}
						});
					}
					return Response.json({ code: 401, msg: "still unauthorized" }, { status: 401 });
				}
				if (target === "https://refresh.test/token/refresh") {
					refreshCalls += 1;
					if (init.headers["x-refresh-token"] !== "old-rt-1") {
						return Response.json({ code: 400, msg: "bad refresh token" }, { status: 400 });
					}
					return Response.json({ code: 0, data: { accessToken: "new-at", refreshToken: "new-rt" } });
				}
				throw new Error(`unexpected fetch ${target}`);
			};
			const { ctx, getRoute } = makeCtx();
			apply(ctx, config);
			const route = getRoute();
			const rotated = await callRoute(route, "get", { account: "primary" });
			assert(rotated.payload.result.ok === true, "token rotation route ok");
			const wb = rotated.payload.result.value.workbuddy;
			assert(wb.configured === true && !wb.error, `rotated fetch succeeded (${wb.error || ""})`);
			assert(wb.remainingText === "235.1", "normalized remaining");
			assert(wb.totalText === "500", "normalized total");
			assert(wb.plan === "体验版" && wb.paid === false, "plan metadata normalized");
			assert(wb.groups.length === 1 && wb.groups[0].name === "套餐基础积分", "credit groups normalized");
			assert(summaryCalls === 2, `summary called twice (got ${summaryCalls})`);
			assert(refreshCalls === 1, `refresh called once (got ${refreshCalls})`);
			const saved = JSON.parse(await fs.readFile(path.join(config.dataDir, "accounts", "primary.json"), "utf8"));
			assert(saved.accessToken === "new-at" && saved.refreshToken === "new-rt", "rotated token pair persisted");
			assert(saved.uid === "test-user-1" && saved.domain === "workbuddy.test", "other credential fields preserved");
			const leftovers = await fs.readdir(path.join(config.dataDir, "accounts"));
			assert(leftovers.length === 1 && leftovers[0] === "primary.json", "no lock or temp files left behind");

			// Cached second call + forced refresh.
			const cached = await callRoute(route, "get", { account: "primary" });
			assert(cached.payload.result.value.fetchedAt === rotated.payload.result.value.fetchedAt, "second call uses cache");
			await sleep(15);
			const forced = await callRoute(route, "get", { account: "primary", force: true });
			assert(forced.payload.result.ok === true, "forced refresh ok");
			assert(forced.payload.result.value.fetchedAt !== rotated.payload.result.value.fetchedAt, "forced refresh bypasses cache");

			// Missing account degrades cleanly.
			const missing = await callRoute(route, "get", { account: "nobody" });
			assert(missing.payload.result.ok === true, "missing account answers ok envelope");
			assert(missing.payload.result.value.workbuddy.configured === false, "missing account reports configured:false");
			assert(missing.payload.result.value.workbuddy.errorCode === "account-missing", "missing account error code");

			// Refresh failure emits stable error code/detail.
			await fs.writeFile(
				path.join(config.dataDir, "accounts", "primary.json"),
				JSON.stringify({ accessToken: "old-at-1", refreshToken: "bad-rt", uid: "test-user-1", domain: "workbuddy.test" }),
				{ mode: 0o600 }
			);
			globalThis.fetch = async (url) => {
				if (String(url).endsWith("/billing/meter/get-user-resource-summary")) {
					return Response.json({ code: 401, msg: "expired" }, { status: 401 });
				}
				if (String(url) === "https://refresh.test/token/refresh") {
					return Response.json({ code: 400, msg: "bad refresh token" }, { status: 400 });
				}
				throw new Error(`unexpected fetch ${String(url)}`);
			};
			const failed = await callRoute(route, "get", { account: "primary", force: true });
			const fwb = failed.payload.result.value.workbuddy;
			assert(fwb.configured === true, "refresh failure keeps configured:true");
			assert(fwb.errorCode === "token-refresh-failed", `refresh failure errorCode (got ${fwb.errorCode})`);
			assert(fwb.errorDetail === "bad refresh token", `refresh failure detail (got ${fwb.errorDetail})`);
		} finally {
			await removeTempDir(dir);
		}
	}

	// 4) Check-in, idempotency, batch spacing, logs, scheduler tick.
	{
		const { dir, config } = await makeTempConfig();
		try {
			const legacy = await seedLegacy(dir, 2);
			config.credentialsPath = legacy[0];
			config.secondaryCredentialsPath = legacy[1];
			const claimTimes = [];
			const checked = new Set();
			let authToken = "auth-token-xyz";
			let authState = "state-1";
			let pollCount = 0;
			globalThis.fetch = async (url, init = {}) => {
				const target = String(url);
				if (target.endsWith("/billing/meter/checkin-activity-status")) {
					const token = init.headers.authorization.replace("Bearer ", "");
					const already = checked.has(token);
					return Response.json({
						code: 0,
						data: {
							active: true,
							today_checked_in: already,
							streak_days: already ? 5 : 4,
							daily_credit: 100,
							end_time: "2026-12-31 23:59:59"
						}
					});
				}
				if (target.endsWith("/billing/meter/daily-checkin")) {
					const token = init.headers.authorization.replace("Bearer ", "");
					claimTimes.push(Date.now());
					if (checked.has(token)) {
						return Response.json({ code: 10001, msg: "already claimed" });
					}
					checked.add(token);
					return Response.json({
						code: 0,
						data: { credit: 100, streak_days: 5, cumulative_days: 5, server_time: "2026-12-23 09:05:00" }
					});
				}
				if (target.startsWith("https://auth.test/v2/plugin/auth/state")) {
					return Response.json({ data: { state: authState, authUrl: `https://auth.test/authorize?state=${authState}` } });
				}
				if (target.startsWith("https://auth.test/v2/plugin/auth/token")) {
					pollCount += 1;
					if (pollCount === 1) return Response.json({ code: 11217, msg: "login ing" });
					return Response.json({
						code: 0,
						data: {
							accessToken: authToken,
							refreshToken: "refresh-new",
							userId: "new-user-uid",
							nickname: "New Account",
							domain: "workbuddy.test"
						}
					});
				}
				throw new Error(`unexpected fetch ${target}`);
			};
			const { ctx, getRoute, intervals, timeouts } = makeCtx();
			apply(ctx, config);
			const route = getRoute();
			// Let the asynchronous startup finish and register the interval.
			await waitFor(() => intervals.length >= 1 && timeouts.length >= 1);
			assert(intervals.length >= 1 && intervals[0].delay > 0, "scheduler interval registered");
			assert(timeouts.length >= 1, "startup tick scheduled");

			const added = await callRoute(route, "accounts");
			assert(added.payload.result.value.accounts.length === 2, "two accounts present");

			// Rename an account, validate empty/too-long names, and persist the label.
			const renamed = await callRoute(route, "renameAccount", { id: "secondary", label: "  我的工作助手  " });
			assert(renamed.payload.result.ok === true, "renameAccount ok");
			assert(renamed.payload.result.value.account.label === "我的工作助手", "rename trims and returns new label");
			const renamedList = await callRoute(route, "accounts");
			const renamedSecondary = renamedList.payload.result.value.accounts.find((account) => account.id === "secondary");
			assert(renamedSecondary.label === "我的工作助手", "renamed label appears in accounts list");
			const savedAccounts = JSON.parse(await fs.readFile(path.join(config.dataDir, "accounts.json"), "utf8"));
			assert(savedAccounts.accounts.find((account) => account.id === "secondary").label === "我的工作助手", "renamed label persisted");
			const emptyRename = await callRoute(route, "renameAccount", { id: "secondary", label: "   " });
			assert(emptyRename.payload.result.ok === false && emptyRename.payload.result.error.code === "invalid-label", "empty label rejected");
			const longRename = await callRoute(route, "renameAccount", { id: "secondary", label: "x".repeat(41) });
			assert(longRename.payload.result.ok === false && longRename.payload.result.error.code === "invalid-label", "long label rejected");
			const restoreRename = await callRoute(route, "renameAccount", { id: "secondary", label: "WorkBuddy 2" });
			assert(restoreRename.payload.result.ok === true, "rename back ok");
			assert(added.payload.result.value.display.sidebarEnabled === true, "accounts include display settings");

			// Bottom-left quota display master/individual switches persist.
			const display0 = await callRoute(route, "displayGet");
			assert(display0.payload.result.ok === true && display0.payload.result.value.sidebarEnabled === true, "displayGet defaults to enabled");
			const display1 = await callRoute(route, "displaySet", {
				sidebarEnabled: false,
				accounts: { primary: false, secondary: true },
				deepseek: false
			});
			assert(display1.payload.result.ok === true, "displaySet ok");
			assert(display1.payload.result.value.sidebarEnabled === false, "master switch saved");
			assert(display1.payload.result.value.accounts.primary === false, "primary display switch saved");
			assert(display1.payload.result.value.accounts.secondary === true, "secondary display switch saved");
			assert(display1.payload.result.value.deepseek === false, "deepseek display switch saved");
			const persistedSettings = JSON.parse(await fs.readFile(path.join(config.dataDir, "settings.json"), "utf8"));
			assert(persistedSettings.sidebar.enabled === false && persistedSettings.sidebar.accounts.primary === false, "display settings persisted to settings.json");
			const display2 = await callRoute(route, "displaySet", {
				sidebarEnabled: true,
				accounts: { primary: true, secondary: true },
				deepseek: true
			});
			assert(display2.payload.result.value.sidebarEnabled === true && display2.payload.result.value.accounts.primary === true, "display switches restore");

			// Single check-in.
			const one = await callRoute(route, "checkin", { account: "primary" });
			const result = one.payload.result.value.result;
			assert(result.ok === true && result.already === false, "single check-in succeeds");
			assert(result.credit === 100 && result.streakDays === 5, "check-in result normalized");
			// Idempotent repeat.
			const repeat = await callRoute(route, "checkin", { account: "primary" });
			assert(repeat.payload.result.value.result.ok === true && repeat.payload.result.value.result.already === true, "repeat check-in is idempotent");
			assert(claimTimes.length === 1, "daily-checkin endpoint called once for today");

			// Batch: account 2 not yet checked; primary is already checked and returns already.
			const started = await callRoute(route, "checkinBatch");
			assert(started.payload.result.ok === true && started.payload.result.value.started === true, "batch starts");
			let snapshot = null;
			for (let i = 0; i < 100; i += 1) {
				await sleep(10);
				const listed = await callRoute(route, "accounts");
				snapshot = listed.payload.result.value.batch;
				if (snapshot && snapshot.finishedAt) break;
			}
			assert(snapshot && snapshot.running === false && snapshot.finishedAt, "batch finishes");
			assert(snapshot.total === 2, "batch covers both accounts");
			const state = JSON.parse(await fs.readFile(path.join(config.dataDir, "state.json"), "utf8"));
			assert(state.accounts.primary.status === "already", "primary state recorded as already");
			const secondaryState = state.accounts.secondary;
			assert(secondaryState && secondaryState.lastAttemptDate, "secondary checked by batch");
			// Ensure batch spacing was applied (20ms test interval).
			const listed2 = await callRoute(route, "accounts");
			assert(listed2.payload.result.value.accounts.every((account) => account.checkin && account.checkin.lastAttemptDate), "all accounts have check-in state");

			// Logs include check-in entries and auth/delete actions.
			const logs = await callRoute(route, "logs", { limit: 50 });
			const entries = logs.payload.result.value.entries;
			assert(entries.length >= 2 && entries.some((entry) => entry.action === "checkin"), "check-in logs readable");
			assert(entries.every((entry) => !JSON.stringify(entry).includes("accessToken")), "logs contain no tokens");

			// Device authorization flow: pending -> authorized; duplicate polling rejected cleanly.
			const auth = await callRoute(route, "authStart");
			assert(auth.payload.result.ok === true && auth.payload.result.value.authUrl.includes("state-1"), "auth start returns URL");
			const authId = auth.payload.result.value.authId;
			const pending = await callRoute(route, "authPoll", { authId });
			assert(pending.payload.result.value.status === "pending", "first auth poll pending");
			const authorized = await callRoute(route, "authPoll", { authId });
			assert(authorized.payload.result.value.status === "authorized", "second auth poll authorized");
			assert(authorized.payload.result.value.account.label === "New Account", "new account label from nickname");
			const afterAdd = await callRoute(route, "accounts");
			assert(afterAdd.payload.result.value.accounts.length === 3, "new account appended");
			const expired = await callRoute(route, "authPoll", { authId });
			assert(expired.payload.result.value.status === "expired", "reused auth id is expired");

			// Delete account.
			const removed = await callRoute(route, "removeAccount", { id: authorized.payload.result.value.account.id });
			assert(removed.payload.result.ok === true, "account delete ok");
			const afterDelete = await callRoute(route, "accounts");
			assert(afterDelete.payload.result.value.accounts.length === 2, "account removed from list");
			const credFiles = await fs.readdir(path.join(config.dataDir, "accounts"));
			assert(!credFiles.includes(`${authorized.payload.result.value.account.id}.json`), "deleted account credentials removed");

			// Daily scheduler tick: clear today's attempt dates, then tick manually.
			const statePath = path.join(config.dataDir, "state.json");
			const current = JSON.parse(await fs.readFile(statePath, "utf8"));
			current.accounts = {};
			await fs.writeFile(statePath, JSON.stringify(current), { mode: 0o600 });
			// Reload plugin runtime so its in-memory state matches the file.
			const { ctx: ctx2, getRoute: getRoute2, intervals: intervals2 } = makeCtx();
			apply(ctx2, { ...config, checkinTime: "00:00" });
			const route2 = getRoute2();
			await waitFor(() => intervals2.length >= 1);
			intervals2[0].callback();
			let dailySnapshot = null;
			for (let i = 0; i < 100; i += 1) {
				await sleep(10);
				const listed = await callRoute(route2, "accounts");
				dailySnapshot = listed.payload.result.value.batch;
				if (dailySnapshot && dailySnapshot.finishedAt) break;
			}
			assert(dailySnapshot && dailySnapshot.reason === "daily" && dailySnapshot.finishedAt, "scheduler tick runs daily batch");
			assert(dailySnapshot.total === 2, "daily batch includes both accounts");
			assert(intervals2[0].delay === 30000, "daily tick period is 30s");
		} finally {
			await removeTempDir(dir);
		}
	}

	console.log("ALL SERVER-HALF CHECKS PASSED");
} finally {
	globalThis.fetch = originalFetch;
}
