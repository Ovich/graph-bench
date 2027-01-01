// The replays an experiment holds of a version that count towards what is asked now: run on to the step finally seen.
import type { ExperimentRecord, RecordsReader } from "../../records/reader";
import { finalStepOf } from "./final-step";

type HeldReplay = ReturnType<RecordsReader["experiments"]["held"]>[number];

export function heldReplays(
	records: RecordsReader,
	{ n, setup }: ExperimentRecord,
): readonly HeldReplay[] {
	const through = finalStepOf(setup.file.read);
	return records.keptUntilChanged(
		`replays of exp:${n} that count, through ${through}`,
		() => {
			const held = records.experiments.held(n);
			const counted = new Set(
				records.samples
					.headsNamed(held.map(({ sampleId }) => sampleId))
					.filter((each) => !through || each.through === through)
					.map(({ id }) => id),
			);
			return held.filter(({ sampleId }) => counted.has(sampleId));
		},
		"experiments",
	);
}
