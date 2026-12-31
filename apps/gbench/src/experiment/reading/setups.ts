// An experiment on its way to start (store-capture §15, slice 3): drafted, its questions written, a budget given. Kept at
// each `start <graph>` and each `start <file>` refused, shown on the page and dropped once `start` makes the experiment;
// nothing of it is printed to the agent.
import { existsSync } from "node:fs";
import type { ExperimentSetup } from "@graph-bench/contracts";
import { dayBudgetOf } from "../../cost/reading";
import type { RecordsReader } from "../../records/reader";

/** The setups whose file is still there: one deleted, a draft tried and thrown away, can't be started. */
export const setupsHeld = (records: RecordsReader) =>
	records.setups.list().filter(({ path }) => existsSync(path));

/** The setups, newest first: ready to start once the person gave a budget. */
export function setupsOf(records: RecordsReader): ExperimentSetup[] {
	const hasBudget = dayBudgetOf(records) !== undefined;
	return setupsHeld(records).map(({ path: _path, ...setup }) =>
		setup.done === 2 && hasBudget ? { ...setup, done: 3 } : setup,
	);
}
