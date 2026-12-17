// `gbench confirm <version>` (grading-v2, criterion-verdicts#D3): what it records on the keep, its refusals, and its
// `next:` lines.
import { afterEach, expect, test } from "bun:test";
import { EXIT } from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import type { ExperimentRecord } from "../records";
import { comparedBench, holds, judged, targetedAll } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

/** v1 "shorter" targets every criterion, beats the original and is kept with the human's yes. */
async function keptBench() {
	const all = await comparedBench(6);
	benches.push(all.bench);
	await all.send("shorter");
	await targetedAll(all.bench, ["v1"]);
	judged(await all.bench.compare(["v1"]), holds("shorter"));
	await all.bench.compare(["v1"]);
	const kept = await all.bench.decide(["v1", "keep", "reads better"], {
		agreed: "yes",
	});
	expect(kept.exit).toBe(EXIT.done);
	return all.bench;
}

/** New answers of both versions on every case, none read yet. */
async function drawnAgain(bench: TagBench, cases = 6) {
	for (const ending of ["", "-2"])
		for (let at = 0; at < cases; at++)
			await bench.resend({ n: "3" }, [`v:c${at}x${ending}`]);
}

const confirmationOf = (bench: TagBench) => {
	const experiment = bench.context.records.experiments.get(
		1,
	) as ExperimentRecord;
	const [v1] = [
		...Experiment.versions(bench.context as never, experiment).values(),
	].filter((each) => each.label.startsWith("v1"));
	return Experiment.confirmation(
		bench.context as never,
		experiment,
		v1?.key ?? "",
	);
};

test("refused: no version, a version kept nowhere, samples out of 1 to 20; each with the line that helps", async () => {
	const bench = await keptBench();
	const none = await bench.confirm([]);
	expect(none.exit).toBe(EXIT.refused);
	expect(none.next).toEqual(["gbench confirm v12 [--samples 5]"]);
	const unkept = await bench.confirm(["v9"]);
	expect(unkept.exit).toBe(EXIT.refused);
	expect(unkept.next).toEqual(["gbench show '@exp'"]);
	const many = await bench.confirm(["v1"], { samples: "21" });
	expect(many.exit).toBe(EXIT.refused);
	expect(many.text).toContain("--samples: 1 to 20 a case");
	expect(many.next).toEqual(["gbench confirm v1 --samples 5"]);
});

test("lacking samples: it says what to draw and the confirm line after, every line runnable as printed", async () => {
	const bench = await keptBench();
	const asked = await bench.confirm(["v1"], { samples: "3" });
	expect(asked.exit).toBe(EXIT.done);
	// v2-F10: the header names the two short, the version's why left to its own show
	expect(asked.text).toMatch(
		/^confirm v1 against original: 3 new samples a case on all \d+ cases, the tuning set and the test set/m,
	);
	expect(asked.next.at(-1)).toBe("gbench confirm v1 --samples 3");
	for (const line of asked.next.slice(0, -1))
		expect(line).toMatch(/^gbench resend \S+ --version (v1|original) --n 3$/);
});

test("confirmed on fresh samples: the keep records the evidence and the targets; confirm says it with the evidence line", async () => {
	const bench = await keptBench();
	expect(confirmationOf(bench)).toMatchObject({
		state: "waiting",
		targets: ["clear", "answers them"],
	});
	await drawnAgain(bench);
	judged(
		await bench.compare(["v1", "original"], { fresh: true }),
		holds("shorter"),
	);
	await bench.compare(["v1", "original"]);
	const recorded = confirmationOf(bench);
	expect(recorded).toMatchObject({
		state: "confirmed",
		targets: ["clear", "answers them"],
	});
	expect(
		recorded?.evidence?.map(({ criterion, wins, cases }) => [
			criterion,
			wins,
			cases,
		]),
	).toEqual([
		["clear", 6, 6],
		["answers them", 6, 6],
	]);
	const said = await bench.confirm(["v1"]);
	expect(said.exit).toBe(EXIT.done);
	expect(said.text).toContain("Confirmed: v1");
	expect(said.text).toContain("better on clear 100 %");
	expect(said.text).not.toMatch(/winner|improved|inconclusive/i);
	expect(said.next).toEqual(["gbench show '@exp'"]);
});
