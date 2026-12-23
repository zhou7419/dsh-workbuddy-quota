/**
 * Shared helpers for the dsh-workbuddy-quota Host half.
 */

/** Node >= 18.17 has AbortSignal.timeout; keep a guard for older runtimes. */
export const timeoutSignal = (ms) =>
	typeof AbortSignal.timeout === "function"
		? AbortSignal.timeout(ms)
		: AbortSignal.abort(new Error(`timeout after ${ms}ms`));

/** Error carrying a stable code/detail so the client can localize it. */
export class WorkBuddyError extends Error {
	constructor(code, message, detail) {
		super(message);
		this.name = "WorkBuddyError";
		this.code = code;
		this.detail = detail;
	}
}

export function classifyError(error) {
	if (error instanceof WorkBuddyError) return error.code;
	const name = error && typeof error === "object" ? error.name : "";
	if (name === "TimeoutError" || name === "AbortError") return "timeout";
	if (error instanceof TypeError) return "network";
	return "unknown";
}

export function errorRecord(configured, error) {
	const code = classifyError(error);
	const message = error instanceof Error ? error.message : String(error);
	let detail = error instanceof WorkBuddyError ? error.detail : undefined;
	if (!detail && code === "unknown") detail = message;
	const record = { configured, errorCode: code, error: message };
	if (detail) record.errorDetail = detail;
	return record;
}

export const roundTo = (value, digits) => {
	const factor = 10 ** digits;
	return Math.round(value * factor) / factor;
};

export const toNumber = (value) => {
	const n = typeof value === "string" ? Number(value) : value;
	return typeof n === "number" && Number.isFinite(n) ? n : 0;
};

/** Format credits with up to two decimals and thousands separators. */
export function formatCredits(value) {
	if (typeof value !== "number" || !Number.isFinite(value)) return null;
	let text = roundTo(value, 2).toFixed(2);
	text = text.replace(/0+$/, "").replace(/\.$/, "");
	const parts = text.split(".");
	parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
	return parts.join(".");
}

/** Format a currency amount with its symbol and two decimals. */
export function formatMoney(value, currency) {
	const symbol = currency === "CNY" ? "¥" : currency === "USD" ? "$" : `${currency} `;
	return `${symbol}${roundTo(toNumber(value), 2).toFixed(2)}`;
}

export function originOf(baseURL) {
	try {
		return new URL(baseURL).origin;
	} catch {
		return "https://www.workbuddy.cn";
	}
}

/** Decode the expiry (seconds) from a JWT without verifying its signature. */
export function decodeExp(token) {
	const payload = jwtPayload(token);
	return typeof payload?.exp === "number" ? payload.exp : null;
}

/** Decode a JWT payload without verifying its signature. */
export function jwtPayload(token) {
	try {
		const segment = String(token).split(".")[1];
		if (!segment) return {};
		return JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
	} catch {
		return {};
	}
}

/** Find the first nested object matching a predicate (bounded by seen set). */
export function findObject(root, predicate) {
	const seen = new Set();
	const stack = [root];
	while (stack.length) {
		const value = stack.pop();
		if (!value || typeof value !== "object" || seen.has(value)) continue;
		seen.add(value);
		if (predicate(value)) return value;
		for (const child of Object.values(value)) {
			if (child && typeof child === "object") stack.push(child);
		}
	}
	return null;
}

/** Read and parse a JSON file; ENOENT propagates for callers that special-case it. */
export async function readJsonFile(fs, file, errorPrefix) {
	let text;
	try {
		text = await fs.readFile(file, "utf8");
	} catch (error) {
		if (error && error.code === "ENOENT") throw error;
		throw new Error(
			`${errorPrefix}：${error instanceof Error ? error.message : String(error)}`
		);
	}
	try {
		return JSON.parse(text);
	} catch {
		throw new Error(`${errorPrefix}：不是有效的 JSON`);
	}
}

/** Atomically write JSON with a temporary sibling and rename. */
export async function writeJsonAtomic(fs, file, value, mode = 0o600) {
	const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	try {
		await fs.writeFile(tmp, JSON.stringify(value, null, 2), { mode });
		await fs.chmod(tmp, mode).catch(() => {});
		await fs.rename(tmp, file);
	} catch (error) {
		await fs.unlink(tmp).catch(() => {});
		throw error;
	}
}
