// What a command waits for before it answers (page-apart#D6): what the judges of an open experiment's last line wrote since
// is read in, and nothing else of its comparisons is read.
import { expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { Compare } from "../compare";
import { answerAsPanel, shopWith } from "./shop.fixture";

setDefaultTimeout(60_000);

test("a command reads in what the judges of the last line wrote, without reading every comparison there is", async () => {
	const shop = shopWith();
	await shop.start();
	// no panel beside it: its judge files wait, and its line ends
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	await shop.tryIt(shop.worktree("a", "Monday it comes, thank you"));
	const { records } = shop;
	const waiting = Compare.comparisonsToJudge(records, 1);
	const answersKept = () =>
		waiting.map(({ n }) => records.comparisons.judgements(n).length);
	expect(waiting.length).toBeGreaterThan(0);
	const before = answersKept();
	for (const record of waiting)
		for (const { path } of Compare.waitingFiles(records, record))
			answerAsPanel(records, path);
	expect(answersKept()).toEqual(before);

	const everyOne = spyOn(records.comparisons, "of");
	try {
		Compare.readAnswersIn(records);
		expect(everyOne).not.toHaveBeenCalled();
	} finally {
		everyOne.mockRestore();
	}
	const after = answersKept();
	for (const [at, held] of after.entries())
		expect(held).toBeGreaterThan(before[at] as number);
	expect(Compare.comparisonsToJudge(records, 1)).toEqual([]);

	Compare.readAnswersIn(records);
	expect(answersKept()).toEqual(after);
});
