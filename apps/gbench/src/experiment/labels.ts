// The pairs the person may label, offered on the page when there are enough: nothing asks for them, nothing waits.
import { type CalibratedExperiment, offerPairs } from "../compare";
import type { ExperimentRecord, Records } from "../records";

/** An experiment as the labels' side reads it. */
export const calibratedOf = ({
	n,
	setup,
}: ExperimentRecord): CalibratedExperiment => ({
	n,
	rubric: setup.rubric,
});

export const offerLabels = (
	records: Records,
	experiment: ExperimentRecord,
): void => offerPairs(records, calibratedOf(experiment));
