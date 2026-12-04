// A changed parameter is named in the context (v2-F12): each params.json key against the parent, a "missing" marker
// counted as no value, so a filled one reads added.
import { expect, test } from "bun:test";
import type { WrittenBody } from "./lab-files";
import { parameterChangesOf } from "./lab-reads";

const withParams = (params: object) =>
	({
		files: { "params.json": JSON.stringify(params) },
	}) as unknown as WrittenBody;

test("a changed, an added and a filled parameter are listed; an unchanged one is not", () => {
	const parent = withParams({
		model: "m",
		max_tokens: 256,
		tool_choice: "missing: not in the stream",
	});
	const child = withParams({
		model: "m",
		max_tokens: 300,
		tool_choice: { type: "auto" },
		betas: ["b"],
	});
	expect(parameterChangesOf(child, parent)).toEqual([
		{ key: "max_tokens", before: 256, after: 300 },
		{ key: "tool_choice", after: { type: "auto" } },
		{ key: "betas", after: ["b"] },
	]);
	expect(parameterChangesOf(parent, parent)).toEqual([]);
});
