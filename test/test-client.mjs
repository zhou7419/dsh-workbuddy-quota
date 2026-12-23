/* Structural validation for the dsh-workbuddy-quota client bundle. */
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const assert = (cond, msg) => {
	if (!cond) throw new Error(`ASSERT FAILED: ${msg}`);
	console.log(`ok - ${msg}`);
};

let registration = null;
globalThis.window = {
	__ModuleLoader__: {
		load(reg) {
			registration = reg;
		}
	}
};

const source = await readFile(new URL("../lib/client.js", import.meta.url), "utf8");
assert(!source.includes("__WB_BIRD_PATH__"), "WorkBuddy logo path is embedded");
assert(!/require\(["']@deepseek-ai\//.test(source), "client bundle loads no Harness client package");
assert(
	!/require\(["'](?!react["']|react-dom["'])/.test(source),
	"client bundle only requires React and react-dom platform seeds"
);
assert(source.includes("createPortal(popoverNode, document.body)"), "popover portals to document.body");

await import(pathToFileURL(new URL("../lib/client.js", import.meta.url).pathname).href);

assert(registration !== null, "bundle registered via window.__ModuleLoader__.load");
assert(registration.id === "dsh-workbuddy-quota", "registration id equals package name");
assert(typeof registration.factory === "function", "factory is a function");

const reactStub = {
	createElement() {
		throw new Error("component rendering is not exercised by this structural check");
	},
	useState() {},
	useEffect() {},
	useCallback() {},
	useRef() {},
	useLayoutEffect() {},
	useId() {
		return ":r0:";
	}
};
const reactDomStub = {
	createPortal() {
		throw new Error("component rendering is not exercised by this structural check");
	}
};
const moduleExports = registration.factory((specifier) => {
	if (specifier === "react") return reactStub;
	if (specifier === "react-dom") return reactDomStub;
	throw new Error(`unexpected require(${JSON.stringify(specifier)})`);
});

assert(moduleExports && typeof moduleExports.apply === "function", "factory exports apply()");
assert(
	Array.isArray(moduleExports.inject) &&
		moduleExports.inject.includes("slots") &&
		moduleExports.inject.includes("locale"),
	"exports.inject is [slots, locale]"
);

let dictionaries = null;
let namespace = null;
let effectLabels = [];
let injectedSlotKeys = [];
let registerCalls = [];
let localeDisposed = false;
const ctx = {
	effect(callback, label) {
		effectLabels.push(label);
		const dispose = callback();
		assert(typeof dispose === "function", `effect ${label} returns a disposer`);
		return dispose;
	},
	locale: {
		register(ns, dicts) {
			namespace = ns;
			dictionaries = dicts;
			return () => {
				localeDisposed = true;
			};
		}
	},
	slots: {
		inject(key, callback) {
			injectedSlotKeys.push(key);
			callback();
			return () => {};
		},
		register(options, component) {
			registerCalls.push({ options, component });
			return () => {};
		}
	}
};
moduleExports.apply(ctx);

assert(namespace === "workbuddy-quota", "locale namespace");
assert(dictionaries && dictionaries.zh && dictionaries.en, "zh and en dictionaries registered");
const zhKeys = Object.keys(dictionaries.zh).sort();
const enKeys = Object.keys(dictionaries.en).sort();
assert(JSON.stringify(zhKeys) === JSON.stringify(enKeys), "zh and en dictionaries share identical keys");
assert(
	zhKeys.every((key) => dictionaries.zh[key].length > 0 && dictionaries.en[key].length > 0),
	"no empty dictionary entries"
);
assert(effectLabels.some((label) => typeof label === "string" && label.includes("dictionaries")), "dictionary effect labelled");
assert(injectedSlotKeys.includes("sidebar.footer.action"), "registers into sidebar.footer.action");
assert(injectedSlotKeys.includes("settings.section"), "registers into settings.section");
assert(injectedSlotKeys.includes("settings.section.icon"), "registers settings.section.icon");
assert(registerCalls.length === 5, "five slot registrations performed");
const settingsSection = registerCalls.find((call) => call.options.name === "settings.section");
assert(settingsSection && settingsSection.options.id === "workbuddy", "settings section id is workbuddy");
assert(settingsSection.options.label() === "dsh-workbuddy", "settings section label is dsh-workbuddy");
assert(typeof settingsSection.options.inject().call === "function", "settings section injects host call");
const pills = registerCalls.filter((call) => call.options.name === "sidebar.footer.action");
assert(pills.length === 3, "three sidebar pill registrations performed");
assert(
	JSON.stringify(pills.map((call) => call.options.id)) ===
		JSON.stringify(["workbuddy-quota", "workbuddy-quota-2", "deepseek-balance"]),
	"entry ids are workbuddy-quota, workbuddy-quota-2 and deepseek-balance"
);
assert(
	registerCalls.every((call) => call.options.locale === "workbuddy-quota"),
	"slot entries use plugin locale namespace"
);
assert(
	registerCalls.every((call) => typeof call.component === "function"),
	"registered components are functions"
);
assert(
	registerCalls
		.filter((call) => typeof call.options.inject === "function")
		.every((call) => typeof call.options.inject().call === "function"),
	"injected share provides host call function"
);
assert(typeof localeDisposed === "boolean", "locale disposal hook is disposable");

console.log("ALL CLIENT STRUCTURE CHECKS PASSED");
