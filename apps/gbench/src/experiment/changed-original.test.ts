// X-1: a changed `original:` starts a new experiment; the one that ran ends, its verdicts and pairs as they were,
// judged against its own original.
import { expect, setDefaultTimeout, test } from "bun:test";
import { git } from "../lib/git-fixture";
import type { ExperimentRecord } from "../records";
import { stateOf } from "./reading/experiment-state";
import { Overview } from "./reading/overview";
import { FILE, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

// git runs several times a version
setDefaultTimeout(60_000);

const FIRST = "Monday it comes, thank you";

test("a changed original: start opens exp:2 and says exp:1 ends; exp:1's verdicts and pairs stay its own", async () => {
	const shop = shopWith();
	const first = git(shop.folder, "rev-parse", "HEAD");
	shop.write(`${FILE}  original: ${first}\n`);
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	const showOne = () =>
		showExperiment(shop.context, {
			verb: "show",
			args: ["exp:1"],
			flags: {},
			folder: shop.folder,
		}).text;
	// its versions' lines, verdicts and the commit each is measured from: the state word and the stages aside
	const versionLinesOne = () =>
		showOne()
			.split("\n")
			.slice(1, -1)
			.filter((each) => !/replays|judging|now:/.test(each));
	const verdictsOne = () =>
		JSON.stringify(
			stateOf(shop.records, shop.records.experiments.get(1) as ExperimentRecord)
				.versions,
		);
	const comparisonsOne = () => shop.records.comparisons.of(1);
	const shownBefore = versionLinesOne();
	const verdictsBefore = verdictsOne();
	const pairsBefore = JSON.stringify(comparisonsOne());

	shop.commit(shop.folder, "it comes Monday, sorry");
	const second = git(shop.folder, "rev-parse", "HEAD");
	shop.write(`${FILE}  original: ${second}\n`);
	const started = await shop.start();
	expect(started.text).toStartWith(
		`exp:2 opened · measured from ${second.slice(0, 7)}, today's commit`,
	);
	expect(started.text).toContain("\n  exp:1 ends, its results kept\n");
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	expect(shop.records.experiments.get(1)?.setup.original).toBe(first);
	expect(shop.records.experiments.get(2)?.setup.original).toBe(second);
	// exp:1 untouched: the same pairs, the same verdicts, against its own original
	expect(JSON.stringify(comparisonsOne())).toBe(pairsBefore);
	expect(verdictsOne()).toBe(verdictsBefore);
	expect(versionLinesOne()).toEqual(shownBefore);
	expect(showOne()).toStartWith("exp:1 idle: ");
	// show exp:<n> --json: each experiment's original, and what each version was judged against; the page's original the same
	const dataOf = (n: number) =>
		showExperiment(shop.context, {
			verb: "show",
			args: [`exp:${n}`],
			flags: { json: true },
			folder: shop.folder,
		}).data as { original: string; judgedAgainst: Record<string, string[]> };
	expect(dataOf(1).original).toBe(first);
	expect(dataOf(1).judgedAgainst).toEqual({ v1: [first] });
	expect(dataOf(2).original).toBe(second);
	const pageOriginal = stateOf(
		shop.records,
		shop.records.experiments.get(1) as ExperimentRecord,
	).versions.find(({ original }) => original)?.commit;
	expect(pageOriginal).toBe(dataOf(1).original);
	// the page's list and the CLI's: exp:1 ended, by the start that took its place; exp:2 new
	expect(
		Overview.of(shop.records).experiments.map(({ n, phase, ended }) => [
			n,
			phase,
			ended,
		]),
	).toEqual([
		[2, "running", undefined],
		[1, "ended", "stopped"],
	]);
	expect(
		showExperiment(shop.context, {
			verb: "show",
			args: [],
			flags: {},
			folder: shop.folder,
		}).text,
	).toMatch(/^exp:2 (running|idle):/);
});

test("the same commit under another name (main, then its sha): the same experiment, nothing said, no new one", async () => {
	const shop = shopWith();
	const branch = git(shop.folder, "rev-parse", "--abbrev-ref", "HEAD");
	const commit = git(shop.folder, "rev-parse", "HEAD");
	shop.write(`${FILE}  original: ${branch}\n`);
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	shop.write(`${FILE}  original: ${commit}\n`);
	// a try takes the file as it is: nothing it asks changed
	const tried = await shop.judged(
		shop.tryIt(shop.worktree("b", "Monday, thank you")),
	);
	expect(tried.exit).toBe(0);
	expect(tried.text).not.toContain("changed since it was started");
	const sent = shop.sent.length;
	const again = await shop.start();
	expect(again.text).toStartWith("exp:1 goes on");
	expect(shop.records.experiments.list().map(({ n }) => n)).toEqual([1]);
	expect(shop.records.experiments.get(1)?.setup.original).toBe(commit);
	// nothing replayed anew: the same original's replays are its own
	expect(shop.sent).toHaveLength(sent);
});
