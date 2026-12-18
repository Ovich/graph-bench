// `resend --tag --missing` (the tag-unit spec): a batch started, waited for and finished by one line, no try paid twice,
// none lost, no loop. The API's count of requests is the judge.

import { afterEach, expect, test } from "bun:test";
import { labVerb } from "../lab";
import { type TagBench, tagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
const made = (options?: Parameters<typeof tagBench>[0]) => {
	const bench = tagBench(options);
	benches.push(bench);
	return bench;
};
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});
const _withLabs = async (bench: TagBench, names: string[], tag = "t") => {
	for (const name of names) await bench.lab(name, tag);
};
const _until = async (holds: () => boolean, ms = 5_000) => {
	for (let waited = 0; !holds() && waited < ms; waited += 10)
		await Bun.sleep(10);
	expect(holds()).toBe(true);
};

test("--missing needs a tag, and 1 to 20", async () => {
	const bench = made();
	await bench.lab("a");
	expect((await bench.resend({ missing: true }, ["a"])).exit).toBe(2);
	for (const n of ["0", "21"])
		expect((await bench.resend({ tag: "t", n, missing: true })).exit).toBe(2);
	expect(bench.total()).toBe(0);
});

test("a request is priced by its own model, spaced or not, never by one named in a tool; fast mode by its own figure", async () => {
	const bench = made();
	const bodyOf = (more: object, indent?: number) =>
		JSON.stringify(
			{
				max_tokens: 1_000_000,
				tools: [{ name: "ask", input_schema: { model: "claude-haiku-5-5" } }],
				messages: [{ role: "user", content: "x" }],
				...more,
			},
			null,
			indent,
		);
	const costOf = async (name: string, body: string) => {
		await labVerb(bench.context as never, {
			verb: "lab",
			args: [],
			flags: { "from-request": `${name}.json`, as: name, tag: name },
			folder: ".",
			inputText: body,
		});
		const dry = await bench.resend({ tag: name, n: "1", dry: true });
		return (dry.data as { estimate: { dollars: number; unpriced: number } })
			.estimate;
	};
	const opus = { model: "claude-opus-5-5" };
	// a million tokens out at $20
	expect((await costOf("first", bodyOf(opus))).dollars).toBeCloseTo(20, 2);
	expect((await costOf("spaced", bodyOf(opus, 2))).dollars).toBeCloseTo(20, 2);
	expect(
		(await costOf("fast", bodyOf({ ...opus, speed: "fast" }))).dollars,
	).toBeCloseTo(40, 2);
	expect(
		(await costOf("slow", bodyOf({ model: "claude-opus-4-8", speed: "fast" })))
			.unpriced,
	).toBe(1);
});
