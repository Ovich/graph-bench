// Grading v2, phases 2 and 3, through the verbs: a criterion graded 1 to 5 by its anchors, and one graded by a judge of
// its own, each reply alone; the picking judge no longer grades it, and as a guardrail its grades can leave no verdict.

import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import {
	comparedBench,
	holds,
	judged,
	judgeFileRead,
	RUBRIC,
} from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

const ANCHORS = {
	"1": "mostly claims the sources do not back",
	"2": "several unbacked or vague claims",
	"3": "one or two",
	"4": "one small vague phrase",
	"5": "every claim backed, nothing added for show",
};
const SHORT = {
	name: "short",
	passes_when: "at most 9 words",
	grader: "script",
	script: "words -9",
};
const NO_BS = {
	name: "no BS",
	asks: "Is every claim backed by the sources, with no filler?",
	grader: "single",
	guardrail: true,
	scale: ANCHORS,
	brief: "Flag every claim the sources do not back, filler and buzzwords.",
};

/** The single graders' files an answer names: `single-<criterion>-<n>.txt`, `own-…` in a comparison of before. */
const singleGraderFilesOf = (answer: VerbAnswer): string[] =>
	answer.text
		.split("\n")
		.flatMap(
			(line) =>
				/Read (.*(?:single|own)-[\w-]+-\d+\.txt), whole/.exec(line)?.[1] ?? [],
		);

/** An dedicated judge at work: each reply alone, graded by a rule on its words, a flag where it is not the top grade. */
function dedicatedJudged(
	answer: VerbAnswer,
	gradeOf: (reply: string) => number,
) {
	for (const path of singleGraderFilesOf(answer)) {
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
					.map(({ id, reply }) => {
						const grade = gradeOf(reply);
						return JSON.stringify({
							reply: id,
							grade,
							flags:
								grade < 5
									? [{ text: reply.slice(0, 20), why: "not in the sources" }]
									: [],
						});
					})
					.join("\n"),
			);
	}
}

async function made() {
	const all = await comparedBench(6, {
		n: "2",
		good: [...RUBRIC, NO_BS, SHORT],
	});
	benches.push(all.bench);
	await all.send("much shorter", "2");
	return all;
}

test("an dedicated judge: its own files, the picking judge never grades it, its grades read by case, a guardrail on them", async () => {
	const { bench } = await made();
	const asked = await bench.compare(["v:c0x-2"], { pairs: "2" });
	expect(asked.text).toMatch(/1 single grader: no BS, each reply alone/);
	const [own] = singleGraderFilesOf(asked);
	// a new comparison names its single graders' files so
	expect(own).toMatch(/[\\/]single-no-bs-1\.txt$/);
	const ownText = readFileSync(own ?? "", "utf8");
	expect(ownText).toContain("criterion: no BS: Is every claim backed");
	expect(ownText).toContain("Flag every claim the sources do not back");
	expect(ownText).toContain("1  mostly claims the sources do not back");
	expect(ownText).not.toMatch(/reply 1:/);
	// the picking judge's file does not name it
	const [picker] = asked.text
		.split("\n")
		.flatMap((line) => /Read (.*judge-\d+\.txt), whole/.exec(line)?.[1] ?? []);
	expect(judgeFileRead(picker ?? "").told).not.toContain("no BS");
	judged(asked, holds("shorter"));
	// the picks are in, its dedicated judge is not: still out
	const waiting = await bench.compare(["v:c0x-2"], { pairs: "2" });
	expect(waiting.exit).toBe(EXIT.stillRunning);
	expect(singleGraderFilesOf(waiting)).toEqual([own ?? ""]);
	dedicatedJudged(waiting, (reply) => (reply.includes("shorter") ? 2 : 5));
	const read = await bench.compare(["v:c0x-2"], { pairs: "2" });
	expect(read.exit).toBe(EXIT.done);
	const shown = await bench.show("compare:1");
	expect(shown.text).toContain("guardrail breached on no BS");
	expect(shown.text).toMatch(
		/no BS \(single grader, 1-5, guardrail\)\s+2\.0\s+5\.0/,
	);
	expect(shown.text).toMatch(/flagged 1 vs 0/);
	const pair = await bench.show("compare:1/1");
	expect(pair.text).toContain("flagged (no BS):");
});

test("a comparison of before, its single grader's files named own-*: still read to the end, no judge broken mid-run", async () => {
	const { bench } = await made();
	const asked = await bench.compare(["v:c0x-2"], { pairs: "2" });
	const { comparisons } = bench.context.records;
	const record = comparisons.get(1);
	// as a gbench of before wrote it: the files, and the setup that names them
	const before = (record?.setup.single ?? []).map(({ criterion, files }) => ({
		criterion,
		files: files.map((path) => {
			const old = path.replace(/single-([\w-]+-\d+\.txt)$/, "own-$1");
			// its answers' path written in it, the old name too
			writeFileSync(
				old,
				readFileSync(path, "utf8").replaceAll("single-no-bs-", "own-no-bs-"),
			);
			rmSync(path);
			return old;
		}),
	}));
	if (!record) throw new Error("no compare:1");
	comparisons.pick(1, [], { setup: { ...record.setup, single: before } });
	judged(asked, holds("shorter"));
	const waiting = await bench.compare(["v:c0x-2"], { pairs: "2" });
	const [old] = singleGraderFilesOf(waiting);
	expect(old).toMatch(/[\\/]own-no-bs-1\.txt$/);
	dedicatedJudged(waiting, (reply) => (reply.includes("shorter") ? 2 : 5));
	const read = await bench.compare(["v:c0x-2"], { pairs: "2" });
	expect(read.exit).toBe(EXIT.done);
	expect((await bench.show("compare:1")).text).toMatch(
		/no BS \(single grader, 1-5, guardrail\)\s+2\.0\s+5\.0/,
	);
});

/** Every picking judge of an answer picks by these grades, criterion by criterion; `before`: in the old format. */
function gradedAs(
	answer: VerbAnswer,
	one: Record<string, number>,
	two: Record<string, number>,
	before = false,
) {
	for (const path of answer.text
		.split("\n")
		.flatMap(
			(line) => /Read (.*judge-\d+\.txt), whole/.exec(line)?.[1] ?? [],
		)) {
		const { picks, pairs } = judgeFileRead(path);
		writeFileSync(
			picks,
			pairs
				.map((pair) =>
					JSON.stringify(
						before
							? { pair: pair.id, grades_1: one, grades_2: two, why: "1" }
							: {
									pair: pair.id,
									criteria: Object.fromEntries(
										Object.keys(one).map((name) => [
											name,
											{
												why: "1",
												pick:
													(one[name] ?? 0) > (two[name] ?? 0)
														? "A"
														: (one[name] ?? 0) < (two[name] ?? 0)
															? "B"
															: "tie",
											},
										]),
									),
								},
					),
				)
				.join("\n"),
		);
	}
}

test("anchors under the pairwise judge: picked by them; a line of the old format written late fails its judge, to run again", async () => {
	const anchored = async () => {
		const all = await comparedBench(6, {
			n: "2",
			good: [RUBRIC[0], { ...RUBRIC[1], scale: ANCHORS }, SHORT],
		});
		benches.push(all.bench);
		await all.send("much shorter", "2");
		return all.bench;
	};
	const bench = await anchored();
	const asked = await bench.compare(["v:c0x-2"], { pairs: "2" });
	const [path] = asked.text
		.split("\n")
		.flatMap((line) => /Read (.*judge-\d+\.txt), whole/.exec(line)?.[1] ?? []);
	const { told } = judgeFileRead(path ?? "");
	expect(told).toContain(
		"is read by those: pick the reply that stands higher on them",
	);
	expect(told).toContain("5  every claim backed, nothing added for show");
	gradedAs(
		asked,
		{ clear: 7, "answers them": 4 },
		{ clear: 7, "answers them": 3 },
	);
	const read = await bench.compare(["v:c0x-2"], { pairs: "2" });
	expect(read.exit).toBe(EXIT.done);
	expect((await bench.show("compare:1")).text).toMatch(
		/\n {2}answers them +\d+ % .* on 6 cases · pairwise\n/,
	);
	// grades of before, written after the open rewrote such files: never a silent gap, the judge is run again
	const other = await anchored();
	const again = await other.compare(["v:c0x-2"], { pairs: "2" });
	gradedAs(
		again,
		{ clear: 7, "answers them": 4 },
		{ clear: 7, "answers them": 3 },
		true,
	);
	const unread = await other.compare(["v:c0x-2"], { pairs: "2" });
	expect(unread.exit).toBe(EXIT.stillRunning);
	expect(unread.text).toMatch(
		/judge file .*judge-1\.txt failed: \d+ lines? (is|are) in the old format .*; run its judge again on the same file/,
	);
	expect(unread.text).toMatch(
		/ {2}Read .*judge-1\.txt, whole, and do exactly what it says\./,
	);
	expect(unread.next[0]).toMatch(/^gbench compare /);
});

test("the rubric refuses anchors on a check, a brief without an dedicated judge, and four anchors", async () => {
	const { bench } = await made();
	const refusedOf = (good: unknown[]) =>
		bench.experimentVerb(
			{ rubric: "r.json", why: "test" },
			JSON.stringify({ good: [...good, SHORT] }),
		);
	expect((await refusedOf([{ ...RUBRIC[0], brief: "b" }])).text).toContain(
		'brief is told to a single grader: add "grader": "single"',
	);
	expect(
		(
			await refusedOf([
				{ ...RUBRIC[0], scale: { "1": "a", "2": "b", "3": "c", "4": "d" } },
			])
		).text,
	).toContain("scale: {");
	expect(
		(await refusedOf([RUBRIC[0], { ...SHORT, name: "s2", scale: ANCHORS }]))
			.text,
	).toContain("scale and brief are a judged criterion's");
});
