/**
 * Direct WorkBuddy model adapter for the DSH LLM seam.
 *
 * Registers the WorkBuddy chat models as DSH providers using the same account
 * credentials the plugin already manages for quotas and check-in. Requests go
 * straight to WorkBuddy's `/v2/chat/completions` endpoint; no external Python
 * gateway or extra API key is needed.
 */
import { randomUUID } from "node:crypto";
import { decodeExp } from "./util.js";

/** Chat models verified against the WorkBuddy upstream. */
export const WORKBUDDY_MODELS = [
	"deepseek-v3",
	"deepseek-v3-0324",
	"deepseek-v3-1",
	"deepseek-v3-0324-lkeap",
	"deepseek-v3-1-lkeap",
	"deepseek-r1",
	"deepseek-r1-0528",
	"deepseek-r1-0528-lkeap",
	"deepseek-v4-flash",
	"deepseek-v4-pro",
	"deepseek-v3-2-volc",
	"kimi-k2.5",
	"kimi-k2.6",
	"kimi-k2.7",
	"kimi-k3-1",
	"kimi-k3-2",
	"hunyuan-chat",
	"hunyuan-2.0-instruct",
	"hunyuan-2.0-thinking",
	"minimax-m2.7",
	"glm-4.7",
	"glm-5.0",
	"glm-5.1",
	"glm-5.2",
	"glm-5.3",
	"glm-5.3-flash",
	"glm-5.0-turbo",
	"glm-5v-turbo",
	"hy3",
	"hy3-preview",
	"hy3-preview-agent",
	"hy4-preview"
];

/**
 * Normalize a configured or persisted visibility allowlist into canonical model
 * order. `null` means no allowlist was supplied (show every built-in model);
 * an empty array is a valid explicit choice that shows no WorkBuddy models.
 */
export function normalizeVisibleModels(value) {
	if (!Array.isArray(value)) return null;
	const wanted = new Set(value.filter((id) => typeof id === "string"));
	return WORKBUDDY_MODELS.filter((id) => wanted.has(id));
}

/** Models whose upstream request accepts `reasoning_effort`. */
export const WORKBUDDY_THINKING_MODELS = new Set([
	"deepseek-v3",
	"deepseek-v3-0324",
	"deepseek-v3-1",
	"deepseek-r1",
	"deepseek-r1-0528",
	"deepseek-v4-flash",
	"deepseek-v4-pro",
	"deepseek-v3-2-volc",
	"glm-5.1",
	"glm-5.0",
	"glm-5.2",
	"glm-5.3",
	"glm-5.3-flash",
	"kimi-k2.5",
	"kimi-k2.6",
	"kimi-k2.7",
	"kimi-k3-1",
	"kimi-k3-2",
	"hy3-preview",
	"hy3-preview-agent",
	"hy4-preview",
	"hunyuan-2.0-thinking"
]);

const REASONING_EFFORTS = [
	{ id: "off", name: "Off" },
	{ id: "low", name: "Low" },
	{ id: "medium", name: "Medium" },
	{ id: "high", name: "High" },
	{ id: "max", name: "Max" }
];

const MODEL_CONTEXT_WINDOW = 128_000;
const MODEL_DEFAULT_MAX_TOKENS = 16_384;
const MODEL_MAX_TOKENS_CAP = 32_768;
const TOKEN_REFRESH_MARGIN_MS = 5 * 60_000;

/** Carry a stable LLM failure code through the DSH runtime failure normalizer. */
export function llmFailure(message, code, status) {
	const failure = { message, code };
	if (typeof status === "number") failure.status = status;
	const error = new Error(message);
	error.code = code;
	error.failure = failure;
	return error;
}

function statusCode(status) {
	if (status === 401 || status === 403) return "AUTH";
	if (status === 402) return "QUOTA";
	if (status === 429) return "RATE_LIMIT";
	if (status >= 500) return "SERVER";
	return `HTTP_${status}`;
}

function credentialFailure(error) {
	const message = error instanceof Error ? error.message : String(error);
	if (error && error.code === "credentials-missing") return llmFailure(message, "MISSING_CREDENTIAL");
	if (error && (error.code === "credentials-invalid" || error.code === "credentials-missing-token")) {
		return llmFailure(message, "INVALID_CREDENTIAL");
	}
	return llmFailure(message, "MISSING_CREDENTIAL");
}

function statusOf(cred) {
	const exp = typeof cred.accessExp === "number" ? cred.accessExp : decodeExp(cred.accessToken);
	return exp ? exp * 1000 : 0;
}

function extractDeltaText(value) {
	if (typeof value === "string") return value;
	if (Array.isArray(value)) {
		let text = "";
		for (const part of value) {
			if (typeof part === "string") text += part;
			else if (part && typeof part === "object" && typeof part.text === "string") text += part.text;
		}
		return text;
	}
	return "";
}

function contentText(blocks) {
	if (!Array.isArray(blocks)) return "";
	let text = "";
	for (const block of blocks) {
		if (block && block.type === "text" && typeof block.text === "string") text += block.text;
	}
	return text;
}

/** Convert DSH request messages into OpenAI chat-completions messages. */
export function toOpenAIMessages(options) {
	const messages = [];
	if (typeof options.system === "string" && options.system.length > 0) {
		messages.push({ role: "system", content: options.system });
	}
	const toolNames = new Map();
	for (const message of options.messages ?? []) {
		if (!message || typeof message !== "object") continue;
		if (message.role === "system") {
			const text = contentText(message.content);
			if (text.length > 0) messages.push({ role: "system", content: text });
			continue;
		}
		if (message.role === "developer") {
			const text = contentText(message.content);
			if (text.length > 0) messages.push({ role: "system", content: text });
			continue;
		}
		if (message.role === "user") {
			const text = contentText(message.content);
			messages.push({ role: "user", content: text });
			continue;
		}
		if (message.role === "assistant") {
			const text = contentText(message.content);
			const toolCalls = [];
			for (const block of message.content ?? []) {
				if (block && block.type === "tool-call") {
					toolCalls.push({
						id: String(block.id ?? ""),
						type: "function",
						function: { name: String(block.name ?? ""), arguments: String(block.arguments ?? "{}") }
					});
					if (block.id && block.name) toolNames.set(String(block.id), String(block.name));
				}
			}
			const entry = { role: "assistant", content: text };
			if (toolCalls.length > 0) entry.tool_calls = toolCalls;
			messages.push(entry);
			continue;
		}
		if (message.role === "tool") {
			const callId = String(message.toolCallId ?? message.source?.callId ?? "");
			const entry = { role: "tool", tool_call_id: callId, content: contentText(message.content) };
			const toolName = toolNames.get(callId);
			if (toolName) entry.name = toolName;
			messages.push(entry);
			continue;
		}
	}
	return messages;
}

function mapReasoningEffort(effort) {
	if (effort === "off") return "none";
	if (effort === "low" || effort === "medium" || effort === "high" || effort === "max") return effort;
	return "max";
}

/** Build the upstream request body for one DSH generation call. */
export function buildRequestBody(options, conversationId) {
	const model = String(options.model);
	const body = {
		model,
		messages: toOpenAIMessages(options),
		temperature: typeof options.temperature === "number" ? options.temperature : 0.7,
		max_tokens: Math.min(
			typeof options.maxTokens === "number" && options.maxTokens > 0
				? Math.floor(options.maxTokens)
				: MODEL_DEFAULT_MAX_TOKENS,
			MODEL_MAX_TOKENS_CAP
		),
		stream: true
	};
	if (conversationId) body.conversationId = conversationId;
	if (WORKBUDDY_THINKING_MODELS.has(model)) {
		body.reasoning_effort = mapReasoningEffort(options.reasoningEffort ?? "max");
	}
	if (Array.isArray(options.stop) && options.stop.length > 0) body.stop = options.stop;
	const tools = Array.isArray(options.tools)
		? options.tools
				.filter((tool) => tool && !tool.deferLoading)
				.map((tool) => ({
					type: "function",
					function: {
						name: String(tool.name),
						description: String(tool.description ?? ""),
						parameters: tool.parameters ?? { type: "object", properties: {} }
					}
				}))
		: [];
	if (tools.length > 0) {
		body.tools = tools;
		body.tool_choice = "auto";
	}
	return body;
}

function buildHeaders(cred, model) {
	const requestId = randomUUID().replaceAll("-", "");
	const headers = {
		authorization: `Bearer ${cred.accessToken}`,
		"x-user-id": typeof cred.uid === "string" ? cred.uid : "",
		"x-product": "SaaS",
		"x-request-id": requestId,
		"x-trace-id": randomUUID().replaceAll("-", "").slice(0, 32),
		"x-model-id": model,
		"content-type": "application/json",
		accept: "text/event-stream"
		// WorkBuddy channel verification rejects requests carrying a User-Agent
		// (code 11128), matching the reference WorkBuddy client's bare Node HTTP.
	};
	if (typeof cred.domain === "string" && cred.domain.length > 0) headers["x-domain"] = cred.domain;
	if (typeof cred.enterpriseId === "string" && cred.enterpriseId.length > 0) {
		headers["x-enterprise-id"] = cred.enterpriseId;
		headers["x-tenant-id"] = cred.enterpriseId;
	}
	return headers;
}

function usageNumber(value) {
	const n = typeof value === "string" ? Number(value) : value;
	return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : 0;
}

function normalizeUsage(raw) {
	if (!raw || typeof raw !== "object") return { inputTokens: 0, outputTokens: 0 };
	const prompt = usageNumber(raw.prompt_tokens ?? raw.input_tokens ?? raw.inputTokens);
	const completion = usageNumber(raw.completion_tokens ?? raw.output_tokens ?? raw.outputTokens);
	const cached = usageNumber(
		raw.prompt_tokens_details?.cached_tokens ??
			raw.prompt_cache_hit_tokens ??
			raw.cache_read_input_tokens ??
			raw.input_tokens_details?.cached_tokens
	);
	const reasoning = usageNumber(
		raw.completion_tokens_details?.reasoning_tokens ?? raw.reasoning_tokens
	);
	const usage = {
		inputTokens: Math.max(0, prompt - cached),
		outputTokens: completion
	};
	if (cached > 0) usage.cacheReadTokens = cached;
	if (reasoning > 0) usage.reasoningTokens = reasoning;
	const total = usageNumber(raw.total_tokens ?? raw.totalTokens);
	if (total > 0) usage.totalTokens = total;
	else if (prompt > 0 || completion > 0) usage.totalTokens = prompt + completion;
	return usage;
}

/** Parse a WorkBuddy SSE body into decoded JSON `data:` payloads. */
export async function* parseSSE(body, onConversationId) {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	let currentEvent = "";
	let finished = false;
	function* handleLine(rawLine) {
		let line = rawLine;
		if (line.endsWith("\r")) line = line.slice(0, -1);
		const trimmed = line.trim();
		if (trimmed.length === 0) {
			currentEvent = "";
			return;
		}
		if (trimmed.startsWith(":")) return;
		if (trimmed.startsWith("event:")) {
			currentEvent = trimmed.slice(6).trim();
			return;
		}
		if (!trimmed.startsWith("data:")) return;
		const dataStr = trimmed.slice(5).trim();
		if (currentEvent === "conversationId") {
			if (dataStr.startsWith("conv-")) onConversationId?.(dataStr);
			currentEvent = "";
			return;
		}
		currentEvent = "";
		if (dataStr === "[DONE]") {
			finished = true;
			return;
		}
		try {
			yield JSON.parse(dataStr);
		} catch {
			// Ignore malformed keep-alive/data fragments like the reference gateway.
		}
	}
	try {
		while (!finished) {
			const { value, done } = await reader.read();
			if (done) break;
			buffer += decoder.decode(value, { stream: true });
			let newline;
			while (!finished && (newline = buffer.indexOf("\n")) >= 0) {
				const line = buffer.slice(0, newline);
				buffer = buffer.slice(newline + 1);
				yield* handleLine(line);
			}
		}
		if (!finished && buffer.length > 0) {
			const tail = buffer + decoder.decode();
			for (const line of tail.split("\n")) yield* handleLine(line);
		}
	} finally {
		try {
			await reader.cancel();
		} catch {
			// The response may already be closed.
		}
	}
}

function providerError(message, status) {
	return llmFailure(message, statusCode(status), status);
}

/**
 * Create the adapter registered with `ctx.llm.registerAdapter`.
 * @param deps - runtime hooks into the plugin's account store.
 */
export function createWorkBuddyModelAdapter(deps) {
	const {
		config,
		getProviderMeta,
		getAccountById,
		getVisibleModels,
		credentialPath,
		readCredentials,
		refreshCredentials,
		wait,
		logger
	} = deps;
	const conversationIds = new Map();

	async function ensureCredential(account) {
		const file = credentialPath(account);
		let cred;
		try {
			cred = await readCredentials(file);
		} catch (error) {
			throw credentialFailure(error);
		}
		if (typeof cred.accessToken !== "string" || cred.accessToken.length === 0) {
			throw llmFailure("WorkBuddy credentials are missing an access token", "MISSING_CREDENTIAL");
		}
		const exp = statusOf(cred);
		if (exp > 0 && exp - Date.now() < TOKEN_REFRESH_MARGIN_MS) {
			try {
				cred = await refreshCredentials(config, file, cred.accessToken, wait);
			} catch (error) {
				throw llmFailure(
					`WorkBuddy token refresh failed: ${error instanceof Error ? error.message : String(error)}`,
					"AUTH"
				);
			}
		}
		return { file, cred };
	}

	async function refreshAfterAuth(file, staleToken) {
		try {
			return await refreshCredentials(config, file, staleToken, wait);
		} catch (error) {
			throw llmFailure(
				`WorkBuddy token refresh failed: ${error instanceof Error ? error.message : String(error)}`,
				"AUTH"
			);
		}
	}

	async function fetchCompletion(options, model, conversationId) {
		const meta = getProviderMeta(options.provider);
		const account = meta ? getAccountById(meta.accountId) : undefined;
		if (!account) {
			throw llmFailure(
				`WorkBuddy account for provider "${options.provider}" is not connected`,
				"MISSING_CREDENTIAL"
			);
		}
		let { file, cred } = await ensureCredential(account);
		const body = buildRequestBody(options, conversationId);
		const url = `${config.modelBaseURL.replace(/\/+$/, "")}/v2/chat/completions`;
		const request = (current) =>
			fetch(url, {
				method: "POST",
				headers: buildHeaders(current, model),
				body: JSON.stringify(body),
				signal: options.signal
			});
		let response;
		try {
			response = await request(cred);
		} catch (error) {
			if (options.signal?.aborted || (error && error.name === "AbortError")) {
				throw llmFailure("WorkBuddy request aborted", "ABORTED");
			}
			throw llmFailure(
				`WorkBuddy transport failed: ${error instanceof Error ? error.message : String(error)}`,
				"TRANSPORT"
			);
		}
		if (response.status === 401 || response.status === 403) {
			await response.text().catch(() => "");
			cred = await refreshAfterAuth(file, cred.accessToken);
			try {
				response = await request(cred);
			} catch (error) {
				if (options.signal?.aborted || (error && error.name === "AbortError")) {
					throw llmFailure("WorkBuddy request aborted", "ABORTED");
				}
				throw llmFailure(
					`WorkBuddy transport failed: ${error instanceof Error ? error.message : String(error)}`,
					"TRANSPORT"
				);
			}
		}
		if (!response.ok) {
			const text = await response.text().catch(() => "");
			let message = text.slice(0, 300);
			try {
				const parsed = JSON.parse(text);
				message =
					(typeof parsed?.error === "string" ? parsed.error : parsed?.error?.message) ||
					parsed?.msg ||
					parsed?.message ||
					message;
			} catch {
				// Keep raw text.
			}
			throw providerError(`WorkBuddy model API failed (HTTP ${response.status}): ${message || "unknown error"}`, response.status);
		}
		if (!response.body) {
			throw llmFailure("WorkBuddy returned an empty response body", "EMPTY_RESPONSE");
		}
		return response;
	}

	function conversationKey(options) {
		if (!options.sessionId) return null;
		return `${options.provider}:${String(options.sessionId)}`;
	}

	async function* generate(options) {
		const model = String(options.model);
		const key = conversationKey(options);
		const conversationId = key ? conversationIds.get(key) : undefined;
		const response = await fetchCompletion(options, model, conversationId);
		const blocks = [];
		let textBlock = null;
		let reasoningBlock = null;
		const toolBlocks = new Map();
		let nextIndex = 0;
		let finishReason = null;
		let rawUsage = null;

		try {
			for await (const event of parseSSE(response.body, (id) => {
				if (key) conversationIds.set(key, id);
			})) {
				if (!event || typeof event !== "object") continue;
				if (event.error || (typeof event.code === "number" && event.code !== 0 && !event.choices && !event.data)) {
					const message =
						typeof event.error === "string"
							? event.error
							: event.error?.message || event.msg || event.message || JSON.stringify(event).slice(0, 300);
					const code = event.error ? "SERVER" : statusCode(Number(event.code) || 500);
					throw llmFailure(`WorkBuddy model error: ${message}`, code);
				}
				if (event.usage && typeof event.usage === "object") rawUsage = event.usage;
				const choices = Array.isArray(event.choices) ? event.choices : [];
				if (choices.length === 0) continue;
				const choice = choices[0];
				const delta = choice.delta || choice.message || {};
				const reasoning = extractDeltaText(delta.reasoning_content ?? delta.reasoning);
				if (reasoning.length > 0) {
					if (!reasoningBlock) {
						reasoningBlock = { kind: "reasoning", index: nextIndex++, text: "" };
						blocks.push(reasoningBlock);
						yield { type: "block-start", index: reasoningBlock.index, blockType: "reasoning" };
					}
					reasoningBlock.text += reasoning;
					yield { type: "reasoning-delta", index: reasoningBlock.index, text: reasoning };
				}
				const content = extractDeltaText(delta.content);
				if (content.length > 0) {
					if (!textBlock) {
						textBlock = { kind: "text", index: nextIndex++, text: "" };
						blocks.push(textBlock);
						yield { type: "block-start", index: textBlock.index, blockType: "text" };
					}
					textBlock.text += content;
					yield { type: "text-delta", index: textBlock.index, text: content };
				}
				if (Array.isArray(delta.tool_calls) && delta.tool_calls.length > 0) {
					for (const toolCall of delta.tool_calls) {
						if (!toolCall || typeof toolCall !== "object") continue;
						const toolIndex = Number.isInteger(toolCall.index) ? toolCall.index : 0;
						let block = toolBlocks.get(toolIndex);
						const name =
							typeof toolCall.function?.name === "string" ? toolCall.function.name : "";
						if (!block) {
							block = {
								kind: "tool",
								index: nextIndex++,
								id: String(toolCall.id || `call_${randomUUID().replaceAll("-", "").slice(0, 16)}`),
								name,
								arguments: ""
							};
							toolBlocks.set(toolIndex, block);
							blocks.push(block);
							yield { type: "block-start", index: block.index, blockType: "tool-call" };
						}
						if (toolCall.id && block.name === "" && !block.started) {
							// Keep the stable generated id emitted in the first delta.
						}
						if (name.length > 0) block.name = name;
						let argumentsDelta = toolCall.function?.arguments;
						if (typeof argumentsDelta !== "string") {
							argumentsDelta = argumentsDelta == null ? "" : JSON.stringify(argumentsDelta);
						}
						block.arguments += argumentsDelta;
						const deltaChunk = {
							type: "tool-call-delta",
							index: block.index,
							id: block.id,
							argumentsDelta
						};
						if (name.length > 0) deltaChunk.name = name;
						yield deltaChunk;
					}
				}
				if (choice.finish_reason) finishReason = choice.finish_reason;
			}
		} catch (error) {
			if (error && typeof error.code === "string" && error.failure) throw error;
			if (options.signal?.aborted) throw llmFailure("WorkBuddy request aborted", "ABORTED");
			throw llmFailure(
				`WorkBuddy stream failed: ${error instanceof Error ? error.message : String(error)}`,
				"STREAM_CLOSED"
			);
		}

		// If the upstream sent reasoning only, mirror the reference gateway and
		// surface it as the visible answer as well.
		if (!textBlock && toolBlocks.size === 0 && reasoningBlock && reasoningBlock.text.trim().length > 0) {
			textBlock = { kind: "text", index: nextIndex++, text: reasoningBlock.text };
			blocks.push(textBlock);
			yield { type: "block-start", index: textBlock.index, blockType: "text" };
			yield { type: "text-delta", index: textBlock.index, text: textBlock.text };
		}

		const ordered = blocks.slice().sort((left, right) => left.index - right.index);
		for (const block of ordered) {
			if (block.kind === "text") {
				yield { type: "block-end", index: block.index, block: { type: "text", text: block.text } };
			} else if (block.kind === "reasoning") {
				yield { type: "block-end", index: block.index, block: { type: "reasoning", text: block.text } };
			} else {
				yield {
					type: "block-end",
					index: block.index,
					block: {
						type: "tool-call",
						id: block.id,
						name: block.name || "unknown",
						arguments: block.arguments || "{}"
					}
				};
			}
		}
		if (ordered.length === 0) {
			throw llmFailure("WorkBuddy returned no content", "EMPTY_RESPONSE");
		}
		let reason;
		if (finishReason === "length" || finishReason === "max_tokens") reason = { kind: "max-tokens" };
		else if (
			finishReason === "tool_calls" ||
			finishReason === "function_call" ||
			(toolBlocks.size > 0 && (!finishReason || finishReason === "stop"))
		) {
			reason = { kind: "tool-calls" };
		} else {
			reason = { kind: "stop" };
		}
		yield { type: "usage", usage: normalizeUsage(rawUsage) };
		yield { type: "finish", reason };
	}

	const adapter = {
		providerInfo(provider) {
			const meta = getProviderMeta(provider);
			return { id: provider, name: meta?.displayName || "WorkBuddy" };
		},
		providerRetryPolicy() {
			return undefined;
		},
		imageRequestPricing() {
			return undefined;
		},
		imageRequestTarget(_provider, _model, image) {
			return { width: image.width, height: image.height, maxBytes: image.bytes };
		},
		async listModels(provider) {
			// Visibility only controls the advertised catalog. resolveModel keeps
			// accepting every built-in model so existing/programmatic routes survive.
			const visible = typeof getVisibleModels === "function" ? normalizeVisibleModels(getVisibleModels()) : null;
			const models = visible === null ? WORKBUDDY_MODELS : visible;
			return models.map((id) => ({
				provider,
				id,
				name: id,
				inputModalities: ["text"]
			}));
		},
		async resolveModel(provider, model) {
			if (!WORKBUDDY_MODELS.includes(model)) {
				throw llmFailure(`WorkBuddy model "${model}" is not supported`, "UNKNOWN_MODEL");
			}
			const info = {
				provider,
				id: model,
				name: model,
				inputModalities: ["text"],
				context: { contextWindow: MODEL_CONTEXT_WINDOW },
				defaultMaxTokens: MODEL_DEFAULT_MAX_TOKENS
			};
			if (WORKBUDDY_THINKING_MODELS.has(model)) {
				info.reasoning = {
					efforts: REASONING_EFFORTS.map((effort) => ({ ...effort })),
					defaultEffort: "max"
				};
			}
			return info;
		},
		async prepareCall(provider, model, signal) {
			const resolved = await adapter.resolveModel(provider, model, signal);
			return {
				model: resolved,
				stream: (options) => generate(options)
			};
		},
		stream(options) {
			return generate(options);
		}
	};
	return adapter;
}
