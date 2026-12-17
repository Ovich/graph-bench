// A comparison no judge works on any more is stopped, never judging (criterion-verdicts T20, v1-F26): its experiment
// ended, or every judge file gone from disk. The page's read and `show @exp` say it alike.
import { afterEach, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { Compare } from "../compare";
import { Experiment } from "../experiment";
import { comparedBench, filesOf } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

const comparisonRead = (bench: TagBench) => {
	const held = bench.context.records.experiments.get(1);
	if (!held) throw new Error("no experiment");
	return Compare.in(bench.context as never, held).comparisons[0];
};

async function unjudged() {
	const all = await comparedBench(6);
	benches.push(all.bench);
	await all.send("shorter");
	const asked = await all.bench.compare(["v1"]);
	return { bench: all.bench, files: filesOf(asked) };
}

test("an ended experiment's unfinished comparison: stopped, 0 of its judges answered, in the read and show @exp", async () => {
	const { bench } = await unjudged();
	expect(comparisonRead(bench)?.stopped).toBeUndefined();
	await bench.experimentVerb({ end: true });
	const read = comparisonRead(bench);
	expect(read?.stopped).toBe("experiment ended");
	expect(read?.judgesIn).toBeUndefined();
	const shown = (await bench.show("exp:1")).text;
	expect(shown).toMatch(
		/compare:1 {2}v1 vs original {2}stopped: 0 of \d+ judges answered/,
	);
	expect(shown).not.toMatch(/compare:1 .*judging/);
	expect(Experiment.detail(bench.context as never, "exp:1")).toBeDefined();
});

test("every judge file gone: stopped, though the experiment is open", async () => {
	const { bench, files } = await unjudged();
	for (const path of files) rmSync(path);
	// reads are kept until the next write; files removed from disk are no write: a fresh process reads them anew
	const { comparisons } = bench.context.records;
	const setup = comparisons.get(1)?.setup;
	if (setup) comparisons.pick(1, [], { setup: { ...setup } });
	expect(comparisonRead(bench)?.stopped).toBe("judge files gone");
	expect((await bench.show("compare:1")).text).toContain(
		"stopped: 0 of 3 judges answered",
	);
	expect((await bench.show("compare:1")).text).not.toContain("judging");
});
