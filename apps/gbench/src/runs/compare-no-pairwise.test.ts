// A rubric with no pairwise criterion (criterion-verdicts T10, D1, D3): single graders and scripts alone. No picking judge
// is asked, so no file of theirs is written; the evidence is per criterion, from the single graders' grades and the
// scripts' marks, the guardrails said; never a Δ, an overall win rate, a NaN or "improved".

import { afterEach, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { comparedBench, filesOf } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

const SCALE = {
	"1": "far off",
	"2": "off",
	"3": "half way",
	"4": "near",
	"5": "exactly",
};
const RUBRIC = [
	{
		name: "business card",
		asks: "Does it read like a business-card title?",
		grader: "single",
		scale: SCALE,
	},
	{
		name: "no BS",
		asks: "Is every claim backed?",
		grader: "single",
		guardrail: true,
		scale: SCALE,
	},
	{
		name: "short",
		passes_when: "at most 9 words",
		grader: "script",
		guardrail: true,
		script: "words -9",
	},
	{
		name: "not empty",
		passes_when: "1 to 20 words",
		grader: "script",
		guardrail: true,
		script: "words 1-20",
	},
];

const singleFilesOf = (answer: VerbAnswer): string[] =>
	answer.text
		.split("\n")
		.flatMap(
			(line) => /Read (.*single-[\w-]+-\d+\.txt), whole/.exec(line)?.[1] ?? [],
		);

/** Each single grader grades every reply it holds by a rule on its words. */
function singleJudged(answer: VerbAnswer, gradeOf: (reply: string) => number) {
	for (const path of singleFilesOf(answer)) {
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
					.map(({ id, reply }) =>
						JSON.stringify({ reply: id, grade: gradeOf(reply), flags: [] }),
					)
					.join("\n"),
			);
	}
}

test("single graders and scripts only: no picking judge file, evidence per criterion, guardrails said, no Δ, overall win rate or NaN", async () => {
	const all = await comparedBench(6, { n: "2", good: RUBRIC });
	benches.push(all.bench);
	const { bench } = all;
	await all.send("a card title", "2");
	const asked = await bench.compare(["v:c0x-2"], { pairs: "2" });
	// no picking judge: none named, none written
	expect(filesOf(asked)).toEqual([]);
	const singles = singleFilesOf(asked);
	expect(singles.length).toBeGreaterThan(0);
	const folder = dirname(singles[0] ?? "");
	expect(readdirSync(folder).filter((name) => /^judge-/.test(name))).toEqual(
		[],
	);
	singleJudged(asked, (reply) => (reply.includes("card") ? 5 : 2));
	const read = await bench.compare(["v:c0x-2"], { pairs: "2" });
	expect(read.exit).toBe(EXIT.done);
	const shown = await bench.show("compare:1");
	for (const text of [read.text, shown.text]) {
		expect(text).not.toContain("NaN");
		expect(text).not.toContain("Δ");
		expect(text).not.toMatch(/overall|improved| W · 0 L · 0 T|no pick\b/i);
		expect(text).toMatch(/business card +\d+ % \(95 % CI/);
		expect(text).toMatch(/short +\d+ % \(95 % CI/);
		expect(text).toMatch(/guardrails?/);
	}
	expect(shown.text).toMatch(/better on [^\n]*business card/);
});
