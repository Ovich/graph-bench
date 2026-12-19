// The pairs the person may label, offered on the page when there are enough: nothing asks for them, nothing waits.
import { type CalibratedExperiment, offerPairs } from "../compare";
import type { ExperimentRecord, Records } from "../records";
import type { FiledExperiment } from "./experiment-state";

/** An experiment as the labels' side reads it: its questions, and the cases nobody is asked. */
export const calibratedOf = ({
	n,
	setup,
}: ExperimentRecord): CalibratedExperiment => ({
	n,
	...(setup.rubric ? { rubric: setup.rubric } : {}),
	...(Array.isArray(setup.cases?.test) ? { heldBack: setup.cases.test } : {}),
});

export const offerLabels = (
	records: Records,
	experiment: FiledExperiment,
): void => offerPairs(records, calibratedOf(experiment));
