// Every judgment is the judging panel's: an answer beside a judge file the panel was never handed is put aside, the agent
// told so once, and the panel judges the file all the same.
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { Compare } from "../compare";
import { answerJudgeFile, shopWith } from "./shop.fixture";

test("an answer written by another than the panel is not counted, and said once with how the panel works; the panel then judges the file", async () => {
	const shop = shopWith();
	await shop.start();
	// no panel beside it: its judge files wait, and its line ends
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	const folder = shop.worktree("a", "Monday it comes, thank you");
	await shop.tryIt(folder);
	const { records } = shop;
	const waiting = Compare.filesToJudge(records, 1);
	const [first = "", second = ""] = waiting;
	const judgements = () =>
		records.comparisons
			.of(1)
			.flatMap(({ n }) => records.comparisons.judgements(n)).length;
	const before = judgements();

	// an agent of the project judges two by itself
	answerJudgeFile(first);
	answerJudgeFile(second);
	Compare.readAnswersIn(records);
	expect(judgements()).toBe(before);
	expect(Compare.filesToJudge(records, 1)).toEqual(waiting);
	const answers = first.replace(/\.txt$/, ".jsonl");
	expect(existsSync(answers)).toBe(false);
	expect(existsSync(`${answers}.not-the-panels`)).toBe(true);
	const said = Compare.takePutAsideText(records);
	expect(said).toContain(
		"2 judge files answered by another than the judging panel: not counted",
	);
	expect(said).toContain("launch no judge yourself");
	expect(said).toContain("gbench try");
	expect(Compare.takePutAsideText(records)).toBeUndefined();

	const given = shop.tryIt("v1");
	const files = await shop.judging();
	await given;
	expect(files).toContain(first);
	expect(judgements()).toBeGreaterThan(before);
	expect(Compare.takePutAsideText(records)).toBeUndefined();
}, 30_000);
