// The agent's side of a calibration that finds a grader not trusted (criterion-verdicts#D4–D6, D8): `gbench calibrate`
// draws after the self-check and asks the person; once labelled it names the criterion under κ 0.6 and reads its
// disagreements; after the rubric fix it verifies on fresh pairs. Every next: line runs as printed.
import { afterEach, expect, test } from "bun:test";
import type { VerbAnswer, VerbRequest } from "@graph-bench/contracts";
import { calibrateVerb } from "../compare";
import { graderPickOf, standingOf } from "../compare/calibration";
import { comparedBench, holds, judged } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

/** v1 "shorter" judged against the baseline, then a self-check of the baseline that holds. */
async function made() {
	const { bench, send } = await comparedBench(14);
	benches.push(bench);
	await send("shorter");
	judged(await bench.compare(["v1"]), holds("shorter"));
	await bench.compare(["v1"]);
	judged(await bench.compare(["original", "original"]), () => "tie");
	await bench.compare(["original", "original"]);
	const call = (flags: Record<string, string | boolean> = {}) =>
		calibrateVerb(
			bench.context as never,
			{
				verb: "calibrate",
				args: [],
				flags,
				folder: ".",
			} as VerbRequest,
		);
	return { bench, call };
}

/** A next: line as the agent runs it: its flags read back from the printed words. */
function flagsOf(line: string): Record<string, string> {
	const [, flag, value] =
		/^gbench calibrate --([a-z-]+) '?([^']*)'?$/.exec(line) ?? [];
	return flag ? { [flag]: value ?? "" } : {};
}

test("after the self-check: drawn and asked; labelled, one criterion not trusted; its disagreements; verified on 20 fresh pairs", async () => {
	const { bench, call } = await made();
	const drawn = await call();
	expect(drawn.text).toMatch(
		/30 baseline pairs drawn \(\d+ by lot, \d+ where the judges split\)/,
	);
	expect(drawn.next).toEqual([
		"gbench human 'Label 30 pairs on the Calibration page, about 10 minutes'",
	]);
	const experiment = bench.context.records.experiments.current();
	if (!experiment) throw new Error("no experiment");
	const set = standingOf(bench.context as never, experiment).open;
	if (!set) throw new Error("no draw");
	const [one, two] = set.criteria;
	expect((await call()).text).toContain("0 of 30 labelled");
	// the person: as the grader on the first criterion, otherwise on the second
	const labelOf = (pick: string | undefined, first: string) =>
		pick === "tie" ? "tie" : pick === first ? "A" : "B";
	for (const pair of set.pairs) {
		const record = bench.context.records.comparisons
			.pairsOf(pair.comparison)
			.find((each) => each.n === pair.n);
		if (!record || !one || !two) continue;
		const graderOne = labelOf(graderPickOf(record, one), pair.first);
		const graderTwo = labelOf(graderPickOf(record, two), pair.first);
		bench.context.records.calibrations.label(set.n, pair.id, one, graderOne);
		bench.context.records.calibrations.label(
			set.n,
			pair.id,
			two,
			graderTwo === "A" ? "B" : graderTwo === "B" ? "tie" : "A",
		);
	}
	const done = await call();
	expect(done.text).toContain("1 not trusted (κ under 0.6)");
	expect(done.next).toEqual([`gbench calibrate --disagreements '${two}'`]);
	const read = await call(flagsOf(done.next[0] ?? ""));
	expect(read.text).toMatch(/\d+ pairs labelled otherwise on answers them/);
	expect(read.next).toEqual([
		"gbench experiment --rubric '<file>' --why '<why>'",
		`gbench calibrate --verify '${two}'`,
	]);
	const verified = await call(flagsOf(read.next[1] ?? ""));
	expect(verified.text).toContain("20 fresh baseline pairs drawn to verify");
	const fresh = standingOf(bench.context as never, experiment).open;
	const seen = new Set(
		set.pairs.map(({ comparison, n }) => `${comparison}/${n}`),
	);
	expect(
		fresh?.pairs.some(({ comparison, n }) => seen.has(`${comparison}/${n}`)),
	).toBe(false);
});

test("a skip in the person's words; refused with no words", async () => {
	const { call } = await made();
	const refused: VerbAnswer = await call({ skip: " " });
	expect(refused.next).toEqual(["gbench calibrate --skip '<their words>'"]);
	expect((await call({ skip: "not now" })).text).toContain("“not now”");
});
