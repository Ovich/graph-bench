// A guardrail is held only where it was read (criterion-verdicts T20, v1-F27): one never read on the fresh samples leaves a
// keep unconfirmed, the guardrail named, in the confirmation record, confirm's words and show vN.
import { afterEach, expect, test } from "bun:test";
import { EXIT } from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import type { ExperimentRecord } from "../records";
import {
	comparedBench,
	holds,
	judged,
	RUBRIC,
	targetedAll,
} from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

/** A guardrail on the rubric; the test records it read on no case, as the confirmed scene had it. */
const GROUNDED = {
	name: "numbers grounded",
	passes_when: "every number is in the sources",
	grader: "script",
	guardrail: true,
	script: "numbers-in-sources",
};

const confirmationOf = (bench: TagBench) => {
	const experiment = bench.context.records.experiments.get(
		1,
	) as ExperimentRecord;
	const v1 = [
		...Experiment.versions(bench.context as never, experiment).values(),
	].find((each) => each.label.startsWith("v1"));
	return Experiment.confirmation(
		bench.context as never,
		experiment,
		v1?.key ?? "",
	);
};

test("targets held up on fresh samples, a guardrail never read: not confirmed, what is missing said", async () => {
	const all = await comparedBench(6, { good: [...RUBRIC, GROUNDED] });
	benches.push(all.bench);
	const { bench } = all;
	await all.send("shorter");
	await targetedAll(bench, ["v1"]);
	judged(await bench.compare(["v1"]), holds("shorter"));
	await bench.compare(["v1"]);
	const kept = await bench.decide(["v1", "keep", "reads better"], {
		agreed: "yes",
	});
	expect(kept.exit).toBe(EXIT.done);
	for (const ending of ["", "-2"])
		for (let at = 0; at < 6; at++)
			await bench.resend({ n: "3" }, [`v:c${at}x${ending}`]);
	judged(
		await bench.compare(["v1", "original"], { fresh: true }),
		holds("shorter"),
	);
	const fresh = await bench.compare(["v1", "original"]);
	expect(fresh.exit).toBe(EXIT.done);
	// as the confirmed scene recorded it: the guardrail read on no case of the fresh comparison
	const { comparisons } = bench.context.records;
	const record = comparisons.get(2);
	if (!record?.setup.evidence) throw new Error("compare:2 has no evidence");
	comparisons.pick(2, [], {
		setup: {
			...record.setup,
			evidenceLine: record.setup.evidenceLine?.replace(
				"guardrails held",
				"guardrails not checked on numbers grounded",
			),
			evidence: record.setup.evidence.map((each) =>
				each.criterion === GROUNDED.name
					? {
							...each,
							wins: 0,
							ties: 0,
							losses: 0,
							cases: 0,
							guardrail: "not checked" as const,
						}
					: each,
			),
		},
	});
	expect(confirmationOf(bench)).toMatchObject({
		state: "guardrail not checked",
		unchecked: ["numbers grounded"],
	});
	const said = (await bench.confirm(["v1"])).text;
	expect(said).toContain(
		"the guardrail numbers grounded was not read on any case",
	);
	expect(said).not.toMatch(/Confirmed|guardrails held/);
	const shown = (await bench.show("v1")).text;
	expect(shown).toContain(
		'Unconfirmed: v1 "shorter" is kept; on fresh samples its targets held up, but the guardrail numbers grounded was not read on any case (compare:2)',
	);
	expect(shown).not.toContain("Confirmed");
});
