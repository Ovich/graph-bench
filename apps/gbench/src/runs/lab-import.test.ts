// Several recorded requests brought in by one line: a first time, and as a version of labs that exist.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT, type VerbRequest } from "@graph-bench/contracts";
import { Experiment, type HeldVersion } from "../experiment";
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
	expect(answer.next).toEqual(["gbench resend --tag day --n 1 --missing"]);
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
	expect(answer.next).toEqual(["gbench resend --tag t --n 1 --missing"]);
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
	// the same line once more is the same version: nothing new, and nothing to send
	const before = bench.total();
	const twice = await imported(bench, files, {
		tag: "t",
		why: "kinder",
		from: "v1",
	});
	expect(twice.text).toContain("3 files: 3 unchanged");
	await bench.resend({ tag: "t", n: "1", missing: true });
	expect(bench.total()).toBe(before);
	expect(bench.context.records.variants.ofLab("c1x")).toHaveLength(4);
	// v1's own requests: the labs hold v1 again, and what is advised names its version whatever they hold
	await imported(
		bench,
		cases.map((name) => fileOf(name, "shorter")),
	);
	await bench.resend({ tag: "t", n: "1" });
	expect(bench.answeredOf("c1x-2")).toBe(2);
	const v3 = versions.get("why:kinder") as HeldVersion;
	expect(Experiment.draw(bench.context as never, v3).line).toBe(
		"gbench resend --tag t --version v3 --n 3",
	);
	// without a why, the next line asks for one
	expect(
		(await imported(bench, [fileOf("c0x", "another")], { tag: "t" })).next,
	).toEqual([
		"gbench resend --tag t --why '<the version, in a line>' --n 1 --missing",
	]);
});

test("a file that is no request, two of one name, a version that is none: nothing is brought in, and it says which", async () => {
	const bench = tagBench();
	benches.push(bench);
	const good = fileOf("bari");
	for (const [files, flags, why] of [
		[[good, { path: "notes.json", text: "{}" }], {}, "notes.json: not a Mess"],
		[
			[good, { ...good, path: "other/bari.json" }],
			{},
			"would both be the lab bari",
		],
		[[good, fileOf("oslo")], { as: "one" }, "would both be the lab one"],
		[[], {}, "no .json file there"],
		[[fileOf("東京"), fileOf("大阪")], {}, "東京.json and requests/大阪.json"],
		[[{ ...good, path: "stdin" }], {}, "stdin has no name: --as <name>"],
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

test("a lab keeps its file's name, hyphens too; another file that would fall on it is refused", async () => {
	const bench = tagBench();
	benches.push(bench);
	await imported(bench, [fileOf("case-a"), fileOf("new york")]);
	expect(
		bench.context.records.labs
			.list()
			.map(({ name }) => name)
			.sort(),
	).toEqual(["case-a", "new_york"]);
	expect(
		(
			await imported(bench, [
				fileOf("case-a", "kind"),
				fileOf("new york", "kind"),
			])
		).text,
	).toContain("2 files: 2 labs with a next request");
	expect((await imported(bench, [fileOf("new_york")])).text).toContain(
		"requests/new_york.json would be the lab new_york, which is new york.json",
	);
	const other = await imported(bench, [fileOf("new+york")]);
	expect(other.text).toContain(
		"requests/new+york.json would be the lab new_york, which is new york.json",
	);
});

test("--from a version equal to the files: nothing new comes in, and the labs stay on what they held", async () => {
	const { bench, cases, send } = await comparedBench(3, { n: "1" });
	benches.push(bench);
	await send("shorter", "1");
	const files = cases.map((name) => fileOf(name));
	const answer = await imported(bench, files, { from: "original", tag: "t" });
	expect(answer.text).toContain("3 files: 3 unchanged");
	await bench.resend({ tag: "t", n: "1" });
	expect([bench.answeredOf("c1x"), bench.answeredOf("c1x-2")]).toEqual([1, 2]);
	// and the lab's files are v1's: what it sends is no third request
	await bench.resend({ n: "1" }, ["c1x"]);
	expect(bench.context.records.variants.ofLab("c1x")).toHaveLength(2);
});

test("an older request brought in again is said, with the why it has, not the one given", async () => {
	const { bench, cases, send } = await comparedBench(3, { n: "1" });
	benches.push(bench);
	await send("shorter", "1");
	await send("kinder", "1");
	const answer = await imported(
		bench,
		cases.map((name) => fileOf(name, "shorter")),
		{ why: "another word for it", tag: "t" },
	);
	expect(answer.text).toContain('3 labs hold v1 "shorter" again');
	expect(answer.text).toContain("it keeps its own why");
	expect(bench.context.records.variants.get("c1x-2")?.why).toBe("shorter");
});

test("after a failed write the same line finishes the version, its why with it; what was made new is named", async () => {
	const { bench, cases, send } = await comparedBench(2, { n: "1" });
	benches.push(bench);
	await send("shorter", "1");
	const { variants } = bench.context.records;
	const add = variants.add;
	variants.add = (variant) => {
		if (variant.lab === "c1x") throw new Error("disk full");
		add(variant);
	};
	const files = [
		fileOf("brandnew"),
		...cases.map((name) => fileOf(name, "kinder")),
	];
	const failed = await imported(bench, files, { why: "kinder", tag: "t" });
	variants.add = add;
	expect(failed.exit).toBe(EXIT.refused);
	expect(failed.text).toContain("made before it: brandnew");
	const again = await imported(bench, files, { why: "kinder", tag: "t" });
	expect(again.text).toContain(
		"3 files: 2 labs with a next request: kinder, 1 unchanged",
	);
	expect(
		cases.map((name) => [
			variants.ofLab(name).length,
			variants.ofLab(name).at(-1)?.why,
		]),
	).toEqual([
		[3, "kinder"],
		[3, "kinder"],
	]);
});

test("a write that fails half way: every lab holds again what it held", async () => {
	const { bench, cases, send } = await comparedBench(3, { n: "1" });
	benches.push(bench);
	await send("shorter", "1");
	const { labs } = bench.context.records;
	const index = (name: string) =>
		readFileSync(
			join(labs.get(name)?.folder ?? "", ".lab", "index.json"),
			"utf8",
		);
	const before = cases.map(index);
	const add = bench.context.records.variants.add;
	bench.context.records.variants.add = (variant) => {
		if (variant.lab === "c2x") throw new Error("disk full");
		add(variant);
	};
	const answer = await imported(
		bench,
		cases.map((name) => fileOf(name, "kinder")),
		{ why: "kinder", from: "original" },
	);
	bench.context.records.variants.add = add;
	expect([answer.exit, answer.text]).toEqual([
		EXIT.refused,
		expect.stringContaining("(disk full): the labs hold what they held"),
	]);
	expect(cases.map(index)).toEqual(before);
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
