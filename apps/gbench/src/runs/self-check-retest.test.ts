// A self-check with single graders tests the judge, not the writer (test–retest): the same replies go to fresh judges
// twice, and the check reads how alike the two gradings are. The writer's own spread between replies is data, never the
// judge's fault; what could not be measured reads "not measured", never failed (exp:28's compare:55).
import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { type TagBench, tagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

const SCALE = {
	"1": "far",
	"2": "off",
	"3": "half",
	"4": "near",
	"5": "right",
};

const singleFilesOf = (answer: VerbAnswer): string[] =>
	answer.text
		.split("\n")
		.flatMap(
			(line) => /Read (.*single-[\w-]+\.txt), whole/.exec(line)?.[1] ?? [],
		);

/** Each named single grader's file answered: `gradeOf` by the reply's words and whether it is the second grading. */
function graded(
	files: readonly string[],
	gradeOf: (reply: string, isAgain: boolean, at: number) => number,
) {
	for (const path of files) {
		const text = readFileSync(path, "utf8");
		const answers = /and nothing else, to\n(.*)\n/.exec(text)?.[1] ?? "";
		const replies = [
			...text.matchAll(/^(r-[0-9a-f]{8})\n((?: {4}.*\n?)+)/gm),
		].map(([, id = "", body = ""]) => ({
			id,
			reply: body.replace(/^ {4}/gm, "").trim(),
		}));
		if (!existsSync(answers))
			writeFileSync(
				answers,
				replies
					.map(({ id, reply }, at) =>
						JSON.stringify({
							reply: id,
							why: "seen",
							grade: gradeOf(reply, path.endsWith("-again.txt"), at),
							flags: [],
						}),
					)
					.join("\n"),
			);
	}
}

/** Each answer its own words: the writer varies, so every pair is graded. */
function varied(bench: TagBench) {
	let turn = 0;
	bench.reply(
		() =>
			new Response(
				[
					{ type: "message_start", message: { usage: { input_tokens: 10 } } },
					{
						type: "content_block_start",
						index: 0,
						content_block: { type: "text", text: "" },
					},
					{
						type: "content_block_delta",
						index: 0,
						delta: { type: "text_delta", text: `answer ${turn++}` },
					},
					{ type: "message_delta", delta: {}, usage: { output_tokens: 5 } },
					{ type: "message_stop" },
				]
					.map((event) => `data: ${JSON.stringify(event)}\n\n`)
					.join(""),
			),
	);
}

async function started() {
	const bench = tagBench();
	benches.push(bench);
	varied(bench);
	for (const [name, words] of [
		["a", "one"],
		["b", "two"],
		["c", "three"],
	] as const)
		await bench.lab(name, "dev", words);
	await bench.experiment(5, "at-end", undefined, {
		cases: { of: "tag:dev" },
		self_check: undefined,
		rubric: {
			judged: [
				{
					name: "one story",
					asks: "one story a line?",
					grader: "single",
					scale: SCALE,
				},
				{ name: "clear", asks: "is it clear?", grader: "single", scale: SCALE },
			],
		},
	});
	await bench.resend({ tag: "dev", n: "3", missing: true });
	return bench;
}

test("single graders only: the replies go to fresh judges twice; alike gradings pass, though the writer's replies differ", async () => {
	const bench = await started();
	const asked = await bench.compare(["baseline", "baseline"]);
	const files = singleFilesOf(asked);
	expect(files.some((path) => path.endsWith("-again.txt"))).toBe(true);
	// the writer varies (5 and 2 between replies); each judge grades a reply the same both times
	graded(files, (_reply, _again, at) => (at % 2 ? 5 : 2));
	const read = await bench.compare(["baseline", "baseline"]);
	expect(read.exit).toBe(EXIT.done);
	expect(read.text).toMatch(
		/one story graded again by fresh judges: \d+ of \d+ the same/,
	);
	expect(read.text).toContain("self-check passed");
	expect(read.text).not.toMatch(/failed|unknown/);
	const record = bench.context.records.comparisons.get(1);
	expect(record?.setup.selfCheck).toBe("passed");
});

test("a judge that grades the same replies far apart fails the self-check, and says so per criterion", async () => {
	const bench = await started();
	const asked = await bench.compare(["baseline", "baseline"]);
	graded(singleFilesOf(asked), (_reply, isAgain) => (isAgain ? 1 : 5));
	const read = await bench.compare(["baseline", "baseline"]);
	expect(read.text).toContain("self-check failed");
	expect(read.text).toMatch(/one story graded again \d+ % the same/);
	expect(bench.context.records.comparisons.get(1)?.setup.selfCheck).toBe(
		"failed",
	);
});

test("a self-check of before, graded once: compare again sends only the second grading, its first grades kept", async () => {
	const bench = await started();
	const asked = await bench.compare(["baseline", "baseline"]);
	graded(singleFilesOf(asked), () => 4);
	await bench.compare(["baseline", "baseline"]);
	// as compare:55 was: no second grading, read as failed for want of a consistency
	const { comparisons } = bench.context.records;
	const record = comparisons.get(1);
	if (!record) throw new Error("no compare:1");
	comparisons.pick(1, [], {
		setup: {
			...record.setup,
			single: (record.setup.single ?? []).filter((each) => !each.retest),
			selfCheck: "failed",
			retest: undefined,
		},
	});
	const again = await bench.compare(["baseline", "baseline"]);
	expect(again.text).toContain("graded once");
	const files = singleFilesOf(again);
	expect(files.length).toBeGreaterThan(0);
	expect(files.every((path) => path.endsWith("-again.txt"))).toBe(true);
	graded(files, () => 4);
	const read = await bench.compare(["baseline", "baseline"]);
	expect(read.text).toContain("self-check passed");
	expect(comparisons.get(1)?.setup.selfCheck).toBe("passed");
});

test("answers a judge wrote are never removed: a line with other inputs reads them, it never draws the comparison again (exp:28's compare:56)", async () => {
	const bench = await started();
	const asked = await bench.compare(["baseline", "baseline"]);
	const files = singleFilesOf(asked);
	graded(files, () => 4);
	const answers = files.map((path) => path.replace(/\.txt$/, ".jsonl"));
	const before = answers.map((path) => readFileSync(path, "utf8"));
	// the same two with sources it was not set up with: once a rebuild that removed every file
	const sources = mkdtempSync(join(tmpdir(), "gb-sources-"));
	writeFileSync(join(sources, "a.md"), "facts");
	const read = await bench.compare(["baseline", "baseline"], { sources });
	expect(read.text).not.toContain("old files are removed");
	expect(read.text).toContain("has answers from its judges");
	expect(answers.map((path) => readFileSync(path, "utf8"))).toEqual(before);
	const after = await bench.compare(["baseline", "baseline"]);
	expect(after.text).toContain("self-check passed");
	expect(bench.context.records.comparisons.get(1)?.setup.selfCheck).toBe(
		"passed",
	);
});
