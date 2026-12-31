// Every experiment as it opens on the page, whole, in one answer: what the page's two addresses say together.
import type {
	ExperimentSetup,
	OverviewExperiment,
} from "@graph-bench/contracts";
import type { Records } from "../records";
import { Overview } from "./reading/overview";

export function experimentsWhole(records: Records): {
	experiments: OverviewExperiment[];
	setups?: ExperimentSetup[];
} {
	const setups = Overview.setupsOf(records);
	return {
		experiments: records.experiments
			.list()
			.flatMap(({ n }) => Overview.shown(records, n) ?? []),
		...(setups.length ? { setups } : {}),
	};
}

export const experimentsWholeResponse = (records: Records): Response =>
	Response.json(experimentsWhole(records));
