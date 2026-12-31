// The pairs the person may label, offered on the page when there are enough: nothing asks for them, nothing waits.
import { offerPairs } from "../compare";
import type { ExperimentRecord, Records } from "../records";
import { calibratedOf } from "./reading/experiment-state";

export const offerLabels = (
	records: Records,
	experiment: ExperimentRecord,
): void => offerPairs(records, calibratedOf(experiment));
