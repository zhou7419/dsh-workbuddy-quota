/* Validation for the direct WorkBuddy model adapter. */
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { apply } from "../lib/index.js";
import { WORKBUDDY_MODELS, buildRequestBody, llmFailure, normalizeVisibleModels, toOpenAIMessages } from "../lib/model.js";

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
async function removeTempDir(dir) {
	await fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
}

function sseResponse(events, status = 200) {
	const encoder = new TextEncoder();
	const chunks = events.map((event) => encoder.encode(event));
	const stream = new ReadableStream({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(chunk);
			controller.close();
		}
	});
	return new Response(stream, {
		status,
		headers: { "content-type": "text/event-stream" }
	});
}

function makeCtx() {
	let route = null;
	let adapter = null;
	let routes = [];
	const replaceCalls = [];
	const emits = [];
	const ctx = {
		connection: {
			requestRejection: () => undefined,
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
		llm: {
			registerAdapter(providerRoutes, nextAdapter) {
				routes = [...providerRoutes];
				adapter = nextAdapter;
				return {
					replace(nextRoutes) {
						routes = [...nextRoutes];
						replaceCalls.push([...nextRoutes]);
					}
				};
			}
		},
		emit(event, payload) {
			emits.push({ event, payload });
		},
		logger: { warn() {} }
	};
	return {
		ctx,
		getRoute: () => route,
		getAdapter: () => adapter,
		getRoutes: () => routes,
		replaceCalls,
		emits
	};
}

async function callRoute(route, method, payload = {}) {
	const response = await route.fetch(
		new Request("http://127.0.0.1/api/workbuddy-quota", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ type: "client-request", rpcId: "rpc", method, payload })
		})
	);
	return (await response.json()).result;
}

async function makeConfig() {
	const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dsh-wb-model-test-"));
	const legacy1 = path.join(dir, "legacy-1.json");
	const legacy2 = path.join(dir, "legacy-2.json");
	await fs.writeFile(
		legacy1,
		JSON.stringify({
			accessToken: "old-at-1",
			refreshToken: "old-rt-1",
			uid: "test-user-1",
			domain: "www.workbuddy.cn",
			nickname: "Test One"
		}),
		{ mode: 0o600 }
	);
	await fs.writeFile(
		legacy2,
		JSON.stringify({
			accessToken: "old-at-2",
			refreshToken: "old-rt-2",
			uid: "test-user-2",
			domain: "www.workbuddy.cn",
			nickname: ""
		}),
		{ mode: 0o600 }
	);
	const config = {
		dataDir: path.join(dir, "data"),
		credentialsPath: legacy1,
		secondaryCredentialsPath: legacy2,
		baseURL: "https://www.workbuddy.cn",
		refreshURL: "https://refresh.test/token/refresh",
		authBaseURL: "https://auth.test",
		modelBaseURL: "https://model.test",
		requestTimeoutMs: 5000,
		checkinEnabled: false,
		checkinTime: "09:05",
		checkinIntervalMs: 60000,
		checkinTimeZone: "Asia/Shanghai"
	};
	return { dir, config };
}

const originalFetch = globalThis.fetch;

try {
	// 1) Request-body conversion covers system, assistant tool calls, and tool results.
	{
		const body = buildRequestBody(
			{
				model: "deepseek-v4-flash",
				system: "top system",
				messages: [
					{ role: "user", content: [{ type: "text", text: "hello" }] },
					{
						role: "assistant",
						content: [
							{ type: "reasoning", text: "hidden" },
							{ type: "text", text: "calling" },
							{ type: "tool-call", id: "call_1", name: "search", arguments: '{"q":"x"}' }
						]
					},
					{ role: "tool", toolCallId: "call_1", content: [{ type: "text", text: "result" }] }
				],
				tools: [
					{
						name: "search",
						description: "Search things",
						parameters: { type: "object", properties: { q: { type: "string" } } }
					}
				],
				maxTokens: 500,
				temperature: 0.2,
				reasoningEffort: "high",
				stop: ["END"]
			},
			"conv-1"
		);
		assert(body.model === "deepseek-v4-flash", "body model");
		assert(body.stream === true && body.max_tokens === 500, "body stream/max_tokens");
		assert(body.temperature === 0.2 && body.reasoning_effort === "high", "temperature and reasoning_effort");
		assert(body.conversationId === "conv-1", "conversationId included");
		assert(body.stop[0] === "END", "stop sequences included");
		const messages = body.messages;
		assert(messages[0].role === "system" && messages[0].content === "top system", "system prompt first");
		assert(messages[1].role === "user" && messages[1].content === "hello", "user message text");
		assert(messages[2].role === "assistant" && messages[2].content === "calling", "assistant text");
		assert(messages[2].tool_calls[0].id === "call_1", "assistant tool call id");
		assert(messages[2].tool_calls[0].function.name === "search", "assistant tool call name");
		assert(messages[2].tool_calls[0].function.arguments === '{"q":"x"}', "assistant tool call arguments");
		assert(messages[3].role === "tool" && messages[3].tool_call_id === "call_1", "tool result call id");
		assert(messages[3].name === "search" && messages[3].content === "result", "tool result name/content");
		assert(body.tools[0].type === "function" && body.tools[0].function.name === "search", "tools mapped to OpenAI");
		assert(body.tool_choice === "auto", "tool_choice auto");
		assert(!("reasoning_content" in messages[2]), "assistant reasoning not sent back");

		const nonThinking = buildRequestBody({ model: "hunyuan-chat", messages: [] }, undefined);
		assert(!("reasoning_effort" in nonThinking), "non-thinking model omits reasoning_effort");
		assert(toOpenAIMessages({ messages: [{ role: "developer", content: [{ type: "text", text: "dev" }] }] })[0].role === "system", "developer text mapped to system");
	}

	// 2) Provider registration, model metadata, streaming (reasoning + text + usage), conversationId reuse.
	{
		const { dir, config } = await makeConfig();
		try {
			const requests = [];
			globalThis.fetch = async (url, init = {}) => {
				const target = String(url);
				if (target === "https://model.test/v2/chat/completions") {
					const body = JSON.parse(init.body);
					requests.push({ headers: init.headers, body });
					return sseResponse([
						"event: conversationId\ndata: conv-abc\n\n",
						'data: {"choices":[{"delta":{"reasoning_content":"Think"}}]}\n\n',
						'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
						'data: {"choices":[{"delta":{"content":"world"}}]}\n\n',
						'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}\n\n',
						"data: [DONE]\n\n"
					]);
				}
				throw new Error(`unexpected fetch ${target}`);
			};
			const fake = makeCtx();
			apply(fake.ctx, config);
			await waitFor(() => fake.getAdapter() !== null && fake.getRoutes().length === 2);
			assert(JSON.stringify(fake.getRoutes()) === JSON.stringify(["workbuddy", "workbuddy2"]), "first two accounts register workbuddy/workbuddy2 routes");
			const adapter = fake.getAdapter();
			const route = fake.getRoute();
			assert(adapter.providerInfo("workbuddy").name === "Test One", "provider display name uses account label");
			assert(adapter.providerInfo("workbuddy2").name === "WorkBuddy 2", "fallback display name");

			const models = await adapter.listModels("workbuddy");
			assert(models.some((model) => model.id === "deepseek-v4-flash"), "model catalog includes deepseek-v4-flash");
			assert(models.every((model) => model.provider === "workbuddy"), "model entries carry provider");
			assert(models.length === 32 && WORKBUDDY_MODELS.length === 32, "default catalog exposes all 32 models");

			// Model visibility: persisted allowlist, applied to every WorkBuddy provider,
			// canonicalized, announced through llm/models-updated, and reloaded on restart.
			const allModelState = await callRoute(route, "modelsGet");
			assert(
				allModelState.ok === true &&
					allModelState.value.available.length === 32 &&
					allModelState.value.visible.length === 32 &&
					allModelState.value.customized === false,
				"modelsGet defaults to every built-in model"
			);
			const pickedModels = ["deepseek-v4-flash", "glm-5.3-flash"];
			const narrowed = await callRoute(route, "modelsSet", { visible: [...pickedModels, "not-a-real-model"] });
			assert(narrowed.ok === true, "modelsSet accepts a visibility allowlist");
			assert(
				JSON.stringify(narrowed.value.visible) === JSON.stringify(pickedModels) && narrowed.value.customized === true,
				"modelsSet canonicalizes the allowlist and ignores unknown ids"
			);
			const filtered = await adapter.listModels("workbuddy");
			assert(JSON.stringify(filtered.map((entry) => entry.id)) === JSON.stringify(pickedModels), "listModels returns only visible models");
			assert(filtered.every((entry) => entry.provider === "workbuddy"), "filtered entries still carry provider");
			const filteredSecond = await adapter.listModels("workbuddy2");
			assert(
				JSON.stringify(filteredSecond.map((entry) => entry.id)) === JSON.stringify(pickedModels),
				"visibility applies to every WorkBuddy provider route"
			);
			assert(
				JSON.stringify(fake.emits.filter((entry) => entry.event === "llm/models-updated").map((entry) => entry.payload)) ===
					JSON.stringify(["workbuddy", "workbuddy2"]),
				"modelsSet emits llm/models-updated for each registered provider"
			);
			const savedModelChoice = JSON.parse(await fs.readFile(path.join(config.dataDir, "settings.json"), "utf8"));
			assert(JSON.stringify(savedModelChoice.models.visible) === JSON.stringify(pickedModels), "model visibility persisted to settings.json");
			const hiddenModel = await adapter.resolveModel("workbuddy", "hunyuan-chat");
			assert(hiddenModel.id === "hunyuan-chat", "hidden model remains resolvable for existing sessions");

			const cleared = await callRoute(route, "modelsSet", { visible: [] });
			assert(cleared.ok === true && cleared.value.visible.length === 0, "empty allowlist is accepted");
			assert((await adapter.listModels("workbuddy")).length === 0, "empty allowlist hides every model");
			const invalidModels = await callRoute(route, "modelsSet", { visible: "deepseek-v4-flash" });
			assert(invalidModels.ok === false && invalidModels.error.code === "invalid-models", "non-array visibility rejected");
			await callRoute(route, "modelsSet", { visible: pickedModels });
			await callRoute(route, "displaySet", { sidebarEnabled: true, deepseek: true });
			const savedAfterDisplay = JSON.parse(await fs.readFile(path.join(config.dataDir, "settings.json"), "utf8"));
			assert(
				JSON.stringify(savedAfterDisplay.models.visible) === JSON.stringify(pickedModels),
				"display settings save preserves model visibility"
			);
			const reloaded = makeCtx();
			apply(reloaded.ctx, config);
			await waitFor(() => reloaded.getAdapter() !== null);
			assert(
				JSON.stringify((await reloaded.getAdapter().listModels("workbuddy")).map((entry) => entry.id)) ===
					JSON.stringify(pickedModels),
				"saved model visibility survives a Host restart"
			);

			const resolved = await adapter.resolveModel("workbuddy", "deepseek-v4-flash");
			assert(resolved.context.contextWindow === 128000 && resolved.defaultMaxTokens === 16384, "model metadata");
			assert(resolved.reasoning && resolved.reasoning.defaultEffort === "max", "thinking model reasoning metadata");
			let unknownError = null;
			try {
				await adapter.resolveModel("workbuddy", "not-a-model");
			} catch (error) {
				unknownError = error;
			}
			assert(unknownError && unknownError.failure.code === "UNKNOWN_MODEL", "unknown model rejected");

			const options = {
				provider: "workbuddy",
				model: "deepseek-v4-flash",
				system: "be brief",
				messages: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
				maxTokens: 64,
				temperature: 0.1,
				reasoningEffort: "max",
				sessionId: "session-1"
			};
			const chunks = [];
			for await (const chunk of adapter.stream(options)) chunks.push(chunk);
			assert(chunks[0].type === "block-start" && chunks[0].blockType === "reasoning", "reasoning block starts first");
			assert(chunks.some((chunk) => chunk.type === "reasoning-delta" && chunk.text === "Think"), "reasoning delta emitted");
			assert(chunks.some((chunk) => chunk.type === "text-delta" && chunk.text === "Hello "), "text delta emitted");
			const textEnd = chunks.find((chunk) => chunk.type === "block-end" && chunk.block.type === "text");
			assert(textEnd && textEnd.block.text === "Hello world", "text block assembled");
			const usage = chunks.find((chunk) => chunk.type === "usage");
			assert(usage && usage.usage.inputTokens === 10 && usage.usage.outputTokens === 5 && usage.usage.totalTokens === 15, "usage normalized");
			const finish = chunks.at(-1);
			assert(finish.type === "finish" && finish.reason.kind === "stop", "finish stop");

			const firstRequest = requests[0];
			assert(firstRequest.headers.authorization === "Bearer old-at-1", "model request uses account access token");
			assert(firstRequest.headers["x-user-id"] === "test-user-1", "model request sends x-user-id");
			assert(firstRequest.headers["x-product"] === "SaaS" && firstRequest.headers["x-model-id"] === "deepseek-v4-flash", "model request identity headers");
			assert(firstRequest.headers["user-agent"] === undefined, "no user-agent header (WorkBuddy rejects it)");
			assert(firstRequest.body.reasoning_effort === "max", "default/explicit reasoning effort sent");
			assert(firstRequest.body.conversationId === undefined, "first request has no conversationId");
			assert(firstRequest.body.messages[0].role === "system" && firstRequest.body.messages[0].content === "be brief", "system prompt sent");

			// Second request on the same session reuses the conversationId.
			for await (const _chunk of adapter.stream({ ...options, sessionId: "session-1" })) {}
			assert(requests[1].body.conversationId === "conv-abc", "conversationId reused for session");

			// Rename updates provider metadata; delete shrinks the route set.
			const renamed = await callRoute(route, "renameAccount", { id: "primary", label: "新名字" });
			assert(renamed.ok === true, "rename via route ok");
			assert(adapter.providerInfo("workbuddy").name === "新名字", "provider display name follows account rename");
			const removed = await callRoute(route, "removeAccount", { id: "secondary" });
			assert(removed.ok === true, "remove secondary ok");
			assert(fake.getRoutes().length === 1 && fake.getRoutes()[0] === "workbuddy", "routes shrink after account removal");
			assert(fake.replaceCalls.some((call) => call.length === 1 && call[0] === "workbuddy"), "adapter replace called with remaining routes");
		} finally {
			await removeTempDir(dir);
		}
	}

	// 2b) Plugin config supplies the default allowlist; a settings-page choice overrides it.
	{
		const { dir, config } = await makeConfig();
		try {
			config.visibleModels = ["glm-5.3-flash", "deepseek-v4-flash", "nope", "deepseek-v4-flash"];
			const fake = makeCtx();
			apply(fake.ctx, config);
			await waitFor(() => fake.getAdapter() !== null);
			const adapter = fake.getAdapter();
			assert(
				JSON.stringify((await adapter.listModels("workbuddy")).map((entry) => entry.id)) ===
					JSON.stringify(["deepseek-v4-flash", "glm-5.3-flash"]),
				"config.visibleModels limits the catalog in canonical order"
			);
			const configuredState = await callRoute(fake.getRoute(), "modelsGet");
			assert(
				configuredState.ok === true &&
					configuredState.value.customized === false &&
					JSON.stringify(configuredState.value.visible) === JSON.stringify(["deepseek-v4-flash", "glm-5.3-flash"]),
				"configured default reported as not customized"
			);
			assert(
				normalizeVisibleModels(undefined) === null && JSON.stringify(normalizeVisibleModels([])) === "[]",
				"normalizeVisibleModels distinguishes unset from empty"
			);
			const overridden = await callRoute(fake.getRoute(), "modelsSet", { visible: ["hunyuan-chat"] });
			assert(
				overridden.ok === true &&
					overridden.value.customized === true &&
					JSON.stringify((await adapter.listModels("workbuddy2")).map((entry) => entry.id)) ===
						JSON.stringify(["hunyuan-chat"]),
				"settings.json choice overrides configured visibleModels"
			);
		} finally {
			await removeTempDir(dir);
		}
	}

	// 3) Tool-call streaming.
	{
		const { dir, config } = await makeConfig();
		try {
			globalThis.fetch = async () =>
				sseResponse([
					'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"search","arguments":""}}]}}]}\n\n',
					'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"q\\":"}}]}}]}\n\n',
					'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"x\\"}"}}]}}]}\n\n',
					'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n',
					"data: [DONE]\n\n"
				]);
			const fake = makeCtx();
			apply(fake.ctx, config);
			await waitFor(() => fake.getAdapter() !== null);
			const adapter = fake.getAdapter();
			const chunks = [];
			for await (const chunk of adapter.stream({
				provider: "workbuddy",
				model: "deepseek-v4-flash",
				messages: [{ role: "user", content: [{ type: "text", text: "search" }] }]
			})) {
				chunks.push(chunk);
			}
			assert(chunks[0].type === "block-start" && chunks[0].blockType === "tool-call", "tool-call block starts");
			assert(chunks.some((chunk) => chunk.type === "tool-call-delta" && chunk.id === "call_1"), "tool-call delta carries id");
			const toolEnd = chunks.find((chunk) => chunk.type === "block-end" && chunk.block.type === "tool-call");
			assert(toolEnd && toolEnd.block.name === "search", "tool-call block name");
			assert(toolEnd.block.arguments === '{"q":"x"}', "tool-call arguments accumulated");
			assert(chunks.at(-1).type === "finish" && chunks.at(-1).reason.kind === "tool-calls", "finish tool-calls");
		} finally {
			await removeTempDir(dir);
		}
	}

	// 4) 401 refreshes the token once and retries; 429 surfaces a stable failure.
	{
		const { dir, config } = await makeConfig();
		try {
			let modelCalls = 0;
			let refreshCalls = 0;
			globalThis.fetch = async (url, init = {}) => {
				const target = String(url);
				if (target === "https://model.test/v2/chat/completions") {
					modelCalls += 1;
					if (init.headers.authorization === "Bearer old-at-1") {
						return Response.json({ error: "expired" }, { status: 401 });
					}
					return sseResponse([
						'data: {"choices":[{"delta":{"content":"ok"}}]}\n\n',
						'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
						"data: [DONE]\n\n"
					]);
				}
				if (target === "https://refresh.test/token/refresh") {
					refreshCalls += 1;
					return Response.json({ code: 0, data: { accessToken: "new-at", refreshToken: "new-rt" } });
				}
				if (target === "https://model.test/v2/chat/completions?429") {
					return Response.json({ error: "rate limited" }, { status: 429 });
				}
				throw new Error(`unexpected fetch ${target}`);
			};
			const fake = makeCtx();
			apply(fake.ctx, config);
			await waitFor(() => fake.getAdapter() !== null);
			const adapter = fake.getAdapter();
			const chunks = [];
			for await (const chunk of adapter.stream({
				provider: "workbuddy",
				model: "hunyuan-chat",
				messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }]
			})) {
				chunks.push(chunk);
			}
			assert(chunks.some((chunk) => chunk.type === "text-delta" && chunk.text === "ok"), "401 refresh retry succeeds");
			assert(modelCalls === 2 && refreshCalls === 1, "model called twice, refresh once");
			const saved = JSON.parse(await fs.readFile(path.join(config.dataDir, "accounts", "primary.json"), "utf8"));
			assert(saved.accessToken === "new-at" && saved.refreshToken === "new-rt", "refreshed model tokens persisted");

			globalThis.fetch = async () => Response.json({ error: "rate limited" }, { status: 429 });
			let rateError = null;
			try {
				for await (const _chunk of adapter.stream({
					provider: "workbuddy",
					model: "hunyuan-chat",
					messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }]
				})) {}
			} catch (error) {
				rateError = error;
			}
			assert(rateError && rateError.failure.code === "RATE_LIMIT" && rateError.failure.status === 429, "429 maps to RATE_LIMIT failure");

			const emptyAdapterError = llmFailure("empty", "EMPTY_RESPONSE");
			assert(emptyAdapterError.failure.code === "EMPTY_RESPONSE" && emptyAdapterError.code === "EMPTY_RESPONSE", "llmFailure helper carries failure facts");
		} finally {
			await removeTempDir(dir);
		}
	}

	console.log("ALL MODEL ADAPTER CHECKS PASSED");
} finally {
	globalThis.fetch = originalFetch;
}
