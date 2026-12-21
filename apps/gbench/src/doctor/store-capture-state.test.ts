// The store capture needs Node's `module.registerHooks` (store-capture §5): 22.15+ or 23.5+, every later major.
import { expect, test } from "bun:test";
import { storeCaptureWordsOf } from "./store-capture-state";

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
