// An experiment on its way to start (store-capture §15, slice 3): drafted, its questions written, dry-run, a budget given.
// Kept at each `start <graph>` and `start <file> --dry-run`, shown on the page and dropped once `start` makes the
// experiment; nothing of it is printed to the agent.
import { existsSync, readFileSync } from "node:fs";
import { relative } from "node:path";
import type { ExperimentSetup } from "@graph-bench/contracts";
import { spendingOf } from "../cost";
import type { Records } from "../records";
import { readExperimentFile } from "./experiment-file";
import { questionsOf } from "./final-step";
import type { Plan } from "./plan";

/** The file read as it is now, and the dry run's plan when it passed. */
export function setupNoted(
	records: Records,
	folder: string,
	path: string,
	checked?: { plan: Plan; needed: number },
): void {
	const before = records.setups.get(path);
	const { file, faults } = readExperimentFile(readFileSync(path, "utf8"));
	const unfilled = faults.filter(({ why }) => why.startsWith("fill:")).length;
	const written = file ? questionsOf(file).length : 0;
	const at = new Date().toISOString();
	const recorded = checked?.plan.recorded;
	records.setups.put({
		path,
		file: relative(folder, path).replaceAll("\\", "/"),
		graph: file?.workOn.graph ?? before?.graph ?? "",
		...(file?.see && !file.see.includes("<fill:") ? { goal: file.see } : {}),
		at,
		done: checked ? 3 : written && !unfilled ? 2 : 1,
		// each figure as of the last dry run: one that faulted keeps the kept count before it
		drafted: {
			at: before?.drafted.at ?? at,
			kept: recorded?.of ?? before?.drafted.kept ?? 0,
			models: file?.mayPayFor ?? before?.drafted.models ?? [],
		},
		questions: {
			written,
			of: Math.max(written, before?.questions.of ?? 1),
			better: file?.better.length ?? 0,
			mustNotWorsen: file?.mustNotWorsen.length ?? 0,
		},
		...(recorded
			? {
					checked: {
						chosen: recorded.cases.length,
						of: recorded.of ?? recorded.cases.length,
						stale: recorded.stale ?? 0,
						outside: recorded.outside ?? [],
						...(recorded.balance ? { balance: recorded.balance } : {}),
					},
					// the runs the pinned cases come from: `start` pins these, whatever the pool kept since
					chosen: recorded.cases.map(({ sourceRun }) => sourceRun),
				}
			: {}),
		budget: checked ? { needed: checked.needed } : {},
	});
}

/** The setups whose file is still there: one deleted, a draft tried and thrown away, can't be started. */
export const setupsHeld = (records: Records) =>
	records.setups.list().filter(({ path }) => existsSync(path));

/** The setups, newest first, the budget as the person gave it: ready to start once it covers what is needed. */
export function setupsOf(records: Records): ExperimentSetup[] {
	const spending = spendingOf(records);
	const given = spending?.cap.dollars;
	return setupsHeld(records).map(({ path, chosen, ...setup }) => {
		// V5-m4: the newest ended experiment of the same file, which this setup starts another after
		const after = records.experiments
			.list()
			.find(
				({ state, setup: { file } }) => state === "ended" && file.path === path,
			)?.n;
		const isCovered =
			setup.done === 3 &&
			spending !== undefined &&
			spending.left >= (setup.budget.needed ?? 0);
		return {
			...setup,
			...(isCovered ? { done: 4 as const } : {}),
			budget: { ...setup.budget, ...(given === undefined ? {} : { given }) },
			...(after === undefined ? {} : { after }),
		};
	});
}
