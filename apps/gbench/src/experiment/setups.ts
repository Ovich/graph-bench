// An experiment on its way to start (store-capture §15, slice 3): drafted, its questions written, a budget given. Kept at
// each `start <graph>` and each `start <file>` refused, shown on the page and dropped once `start` makes the experiment;
// nothing of it is printed to the agent.
import { existsSync, readFileSync } from "node:fs";
import { relative } from "node:path";
import type { ExperimentSetup } from "@graph-bench/contracts";
import { spendingOf } from "../cost";
import type { Records } from "../records";
import { readExperimentFile } from "./experiment-file";
import { questionsOf } from "./final-step";

/** The file read as it is now, no experiment made of it. */
export function setupNoted(
	records: Records,
	folder: string,
	path: string,
): void {
	const before = records.setups.get(path);
	const read = readExperimentFile(readFileSync(path, "utf8"));
	const { file } = read;
	const unfilled =
		read.unfilled.length +
		read.faults.filter(({ why }) => why.startsWith("fill:")).length;
	const written = file ? questionsOf(file).length : 0;
	records.setups.put({
		path,
		file: relative(folder, path).replaceAll("\\", "/"),
		graph: file?.workOn.graph ?? before?.graph ?? "",
		...(file?.see && !file.see.includes("<fill:") ? { goal: file.see } : {}),
		at: new Date().toISOString(),
		done: written && !unfilled ? 2 : 1,
		questions: {
			written,
			of: Math.max(written, before?.questions.of ?? 1),
		},
	});
}

/** The setups whose file is still there: one deleted, a draft tried and thrown away, can't be started. */
export const setupsHeld = (records: Records) =>
	records.setups.list().filter(({ path }) => existsSync(path));

/** The setups, newest first: ready to start once the person gave a budget. */
export function setupsOf(records: Records): ExperimentSetup[] {
	const hasBudget = spendingOf(records)?.cap.dollars !== undefined;
	return setupsHeld(records).map(({ path: _path, ...setup }) =>
		setup.done === 2 && hasBudget ? { ...setup, done: 3 } : setup,
	);
}
