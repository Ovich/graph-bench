// Several recorded requests brought in by one line: a first time, and as a version of labs that exist.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT, type VerbRequest } from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import { labVerb } from "../lab";
import { filesNamed } from "../lib/given-text";
import type { ExperimentRecord } from "../records";
import { comparedBench } from "./compare-bench";
import { type TagBench, tagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});
const fileOf = (name: string, system?: string) => ({
	path: `requests/${name}.json`,
	text: JSON.stringify({
		model: "claude-haiku-5-5",
		max_tokens: 100,
		...(system ? { system } : {}),
		messages: [{ role: "user", content: `${name} what is asked` }],
	}),
});
const imported = (
	bench: TagBench,
	files: ReturnType<typeof fileOf>[],
	flags: Record<string, string> = {},
) =>
	labVerb(
		bench.context as never,
		{
			verb: "lab",
			args: [],
			flags: { "from-request": "requests", ...flags },
			folder: ".",
			files,
		} as VerbRequest,
	);

test("a folder, the first time: a lab a file, named after it, and one line of answer", async () => {
	const bench = tagBench();
	benches.push(bench);
	const names = ["bari", "new york", "oslo"];
	const answer = await imported(
		bench,
		names.map((name) => fileOf(name)),
		{ tag: "day" },
	);
	expect([answer.exit, answer.text.split("\naddress")[0]]).toEqual([
		EXIT.done,
		"3 files: 3 new labs",
	]);
	expect(answer.next).toEqual(["gbench resend --tag day --n 1"]);
	expect(
		bench.context.records.labs.tagged("day").map(({ name }) => name),
	).toEqual(["bari", "new_york", "oslo"]);
	// the same files once more change nothing
	const again = await imported(
		bench,
		names.map((name) => fileOf(name)),
	);
	expect(again.text).toContain("3 files: 3 unchanged");
});

test("the next time, a version: each lab's next request, one why, written from the version named", async () => {
	const { bench, cases, send } = await comparedBench(3, { n: "1" });
	benches.push(bench);
	await send("shorter", "1");
	await send("dropped", "1");
	const files = cases.map((name) => fileOf(name, "from the shorter one"));
	const answer = await imported(bench, files, {
		tag: "t",
		why: "kinder",
		from: "v1",
	});
	expect(answer.text).toContain(
		'3 files: 3 labs with a next request from v1 "shorter": kinder',
	);
	expect(answer.next).toEqual(["gbench resend --tag t --n 1"]);
	expect(bench.context.records.variants.get("c1x-4")).toMatchObject({
		parent: "c1x-2",
		why: "kinder",
	});
	await bench.resend({ tag: "t", n: "1" });
	const versions = Experiment.versions(
		bench.context as never,
		bench.context.records.experiments.get(1) as ExperimentRecord,
	);
	expect(versions.get("why:kinder")).toMatchObject({ number: 3 });
	expect(versions.get("why:kinder")?.cases.size).toBe(3);
	// what is v1's request already leaves the labs on the newest
	await imported(
		bench,
		cases.map((name) => fileOf(name, "shorter")),
		{
			from: "v1",
		},
	);
	const sent = bench.answeredOf("c1x-4");
	await bench.resend({ tag: "t", n: "1" });
	expect(bench.answeredOf("c1x-4")).toBe(sent + 1);
	// without a why, the next line asks for one
	expect(
		(await imported(bench, [fileOf("c0x", "another")], { tag: "t" })).next,
	).toEqual(["gbench resend --tag t --why '<the version, in a line>' --n 1"]);
});

test("a file that is no request, two of one name, a version that is none: nothing is brought in, and it says which", async () => {
	const bench = tagBench();
	benches.push(bench);
	const good = fileOf("bari");
	for (const [files, flags, why] of [
		[[good, { path: "notes.json", text: "{}" }], {}, "notes.json: not a Mess"],
		[[good, { ...good, path: "other/bari.json" }], {}, "the same name"],
		[[good, fileOf("oslo")], { as: "one" }, "--as names one lab"],
		[[good], { from: "v9" }, "--from takes a version of the open experiment"],
	] as const) {
		const answer = await imported(bench, [...files], flags);
		expect([answer.exit, answer.text]).toEqual([
			EXIT.refused,
			expect.stringContaining(why),
		]);
		expect(answer.text).toContain("nothing was brought in");
	}
	expect(bench.context.records.labs.list()).toEqual([]);
});

test("a folder is its .json files in order; a word that is no path is not read as one", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-import-"));
	for (const name of ["b.json", "a.json", "notes.txt"])
		writeFileSync(join(folder, name), "{}");
	expect(filesNamed([folder])).toEqual([
		join(folder, "a.json"),
		join(folder, "b.json"),
	]);
	expect(filesNamed([join(folder, "a.json"), "research/r1/3"])).toBeUndefined();
});
