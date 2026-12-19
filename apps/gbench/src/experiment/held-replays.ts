// The replays an experiment holds of a version that count towards what is asked now: run on to the step finally seen, none
// set aside. Those made to confirm it on cases worked on are a set of their own.
import type { ExperimentRecord, Records } from "../records";
import { finalStepOf } from "./final-step";

type HeldReplay = ReturnType<Records["experiments"]["held"]>[number];

export function heldReplays(
	records: Records,
	{ n, setup }: ExperimentRecord,
	isFresh = false,
): HeldReplay[] {
	const through = setup.file && finalStepOf(setup.file.read);
	const fresh = new Set(setup.fresh);
	const held = records.experiments
		.held(n)
		.filter(({ sampleId }) => fresh.has(sampleId) === isFresh);
	const counted = new Set(
		records.samples
			.headsNamed(held.map(({ sampleId }) => sampleId))
			.filter((each) => !each.isAside && (!through || each.through === through))
			.map(({ id }) => id),
	);
	return held.filter(({ sampleId }) => counted.has(sampleId));
}
