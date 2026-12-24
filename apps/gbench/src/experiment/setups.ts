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
	const questions = file ? questionsOf(file) : [];
	const guardrails = questions.filter(({ guardrail }) => guardrail).length;
	const written = questions.length;
	const at = new Date().toISOString();
	records.setups.put({
		path,
		file: relative(folder, path).replaceAll("\\", "/"),
		graph: file?.workOn.graph ?? before?.graph ?? "",
		...(file?.workOn.step ? { step: file.workOn.step } : {}),
		...(file?.see && !file.see.includes("<fill:") ? { goal: file.see } : {}),
		at,
		done: written && !unfilled ? 2 : 1,
		drafted: { at: before?.drafted.at ?? at },
		questions: {
			written,
			of: Math.max(written, before?.questions.of ?? 1),
			better: written - guardrails,
			mustNotWorsen: guardrails,
		},
		budget: {},
	});
}

/** The setups whose file is still there: one deleted, a draft tried and thrown away, can't be started. */
export const setupsHeld = (records: Records) =>
	records.setups.list().filter(({ path }) => existsSync(path));

/** The setups, newest first, the budget as the person gave it: ready to start once there is one. */
export function setupsOf(records: Records): ExperimentSetup[] {
	const spending = spendingOf(records);
	const given = spending?.cap.dollars;
	return setupsHeld(records).map(({ path, ...setup }) => {
		// V5-m4: the newest ended experiment of the same file, which this setup starts another after
		const after = records.experiments
			.list()
			.find(
				({ state, setup: { file } }) => state === "ended" && file.path === path,
			)?.n;
		return {
			...setup,
			...(setup.done === 2 && given !== undefined ? { done: 3 as const } : {}),
			budget: given === undefined ? {} : { given },
			...(after === undefined ? {} : { after }),
		};
	});
}
