// Which experiment a start of a file takes: the one it holds when nothing it is made of changed, else a new one; one
// finish ended is never reopened by its file.
import type { ExperimentFile } from "@graph-bench/contracts";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { Versions } from "../versions";
import { experimentAddress, experimentOfFile } from "./experiment-state";
import { Overview } from "./overview";
import { planOf } from "./plan";

/** What an experiment of this file holds already, when nothing it is made of changed. */
function heldBy(
	records: Records,
	path: string,
	read?: ExperimentFile,
): ExperimentRecord | undefined {
	const found = experimentOfFile(records, path);
	const before = found?.setup.file.read;
	return !before ||
		!read ||
		(Bun.deepEquals(before.workOn, read.workOn) &&
			Bun.deepEquals(before.final, read.final) &&
			Bun.deepEquals(before.cases, read.cases) &&
			before.original === read.original)
		? found
		: undefined;
}

/** The file read against the project, the cases its experiment holds kept; `only`, those a dry run chose. */
export function plannedOf(
	{ records, folder }: VerbContext<Records>,
	path: string,
	only?: readonly string[],
) {
	const first = planOf(records, folder, path, undefined, only);
	const held = "plan" in first && heldBy(records, path, first.plan.read);
	if (!held) return { planned: first, held: undefined, finished: undefined };
	const finished = finishedText(records, held);
	// T141: its pin went with it; measured from elsewhere now, it is another experiment (SH3-11), said
	if (
		finished &&
		"plan" in first &&
		!Versions.isSameCommit(held.setup.original, first.plan.original)
	)
		return {
			planned: planOf(records, folder, path, undefined, only, held.n),
			held: undefined,
			finished: undefined,
		};
	return {
		planned: planOf(records, folder, path, held.setup),
		held,
		finished,
	};
}

/** m7, SH3-11: one finish ended, a version confirmed or nothing, is never reopened by its file; one another start stopped goes on. */
function finishedText(
	records: Records,
	held: ExperimentRecord,
): string | undefined {
	const finished =
		held.state === "ended"
			? Overview.finishedWordsOf(records, held)
			: undefined;
	return finished
		? `${experimentAddress(held.n)} ended: ${finished}; its file starts it no more: another experiment takes other cases, steps or original`
		: undefined;
}

/** What shows the ended experiment, and how to start another. */
export const FINISHED_NEXT = ["gbench show", "gbench start --help"];
