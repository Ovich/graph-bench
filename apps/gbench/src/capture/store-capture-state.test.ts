// The store capture needs Node's `module.registerHooks` (store-capture §5): 22.15+ or 23.5+, every later major.
import { expect, test } from "bun:test";
import {
	storeCaptureHereOf,
	storeCaptureWordsOf,
	withPythonStoreGap,
} from "./store-capture-state";

test("on from 22.15 and 23.5 and every later major; off before, with why; off with no node", () => {
	for (const on of ["v22.15.0", "v23.5.1", "v24.0.0", "v26.1.0"])
		expect(storeCaptureWordsOf(on)).toBe("on");
	expect(storeCaptureWordsOf("v22.12.0")).toBe(
		"off (Node 22.12 can't load the store hook: needs 22.15+ or 23.5+; model calls are still captured)",
	);
	expect(storeCaptureWordsOf("v23.4.0")).toContain("off (Node 23.4");
	expect(storeCaptureWordsOf("v20.11.0")).toContain("off (Node 20.11");
	expect(storeCaptureWordsOf(undefined)).toContain("off (no node found");
});

test("a project of Python graphs alone is offered no command that would keep a store; one with a JS graph still is (V1-28)", () => {
	const lineFor = (...languages: string[]) =>
		withPythonStoreGap(
			storeCaptureHereOf(false),
			languages.map((language) => ({ id: `${language}_shop`, language })),
		);
	expect(lineFor("python")).toBe(
		"store capture: off · the store hook captures Node graphs only, and python_shop is Python",
	);
	expect(lineFor("js", "python")).toContain(
		"gbench record <your app's command>",
	);
	expect(lineFor("js")).toContain("gbench record <your app's command>");
});

test("F13: an app of Python alone, with no langgraph.json, is offered no gbench record either; a server's line stays", () => {
	expect(withPythonStoreGap(storeCaptureHereOf(false), [], true)).toBe(
		"store capture: off · the store hook captures Node graphs only, and this app is Python",
	);
	expect(withPythonStoreGap(storeCaptureHereOf(false), [])).toContain(
		"gbench record <your app's command>",
	);
});
