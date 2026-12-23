// X-1: a changed `original:` starts a new experiment; the one that ran ends, its verdicts and pairs as they were,
// judged against its own original.
import { expect, setDefaultTimeout, test } from "bun:test";
import { git } from "../lib/git-fixture";
import type { ExperimentRecord } from "../records";
import { stateOf } from "./experiment-state";
import { Overview } from "./overview";
import { FILE, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

// git runs several times a version
setDefaultTimeout(60_000);

const FIRST = "Monday it comes, thank you";

test("a changed original: the dry run says it starts exp:2 and exp:1 ends; exp:1's verdicts and pairs stay its own", async () => {
	const shop = shopWith();
	const first = git(shop.folder, "rev-parse", "HEAD");
	shop.write(`${FILE}  original: ${first}\n`);
	await shop.judged(shop.start());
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
	const said = `your file's original (${second.slice(0, 7)}) differs from exp:1's (${first.slice(0, 7)}): this starts exp:2; exp:1 ends`;
	const dry = await shop.start({ "dry-run": true });
	expect(dry.text).toContain(said);
	expect(shop.records.experiments.get(1)?.state).toBe("running");

	const started = await shop.judged(shop.start());
	expect(started.text).toContain(said);
	expect(started.text).toContain("exp:2 started");
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	expect(shop.records.experiments.get(1)?.setup.original).toBe(first);
	expect(shop.records.experiments.get(2)?.setup.original).toBe(second);
	// exp:1 untouched: the same pairs, the same verdicts, against its own original
	expect(JSON.stringify(comparisonsOne())).toBe(pairsBefore);
	expect(verdictsOne()).toBe(verdictsBefore);
	expect(versionLinesOne()).toEqual(shownBefore);
	expect(showOne()).toStartWith("exp:1 ended");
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
	).toStartWith("exp:2 running");
});
