// Which experiment a start of a file takes: the one it holds when nothing it is made of changed, ended or not, else a
// new one.
import type { ExperimentFile } from "@graph-bench/contracts";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { Versions } from "../versions";
import { experimentAddress, experimentOfFile } from "./experiment-state";
import { isSameExperiment } from "./file-taken";
import { Overview } from "./overview";
import { type Planned, planOf } from "./plan";

/** What an experiment of this file holds already, when nothing it is made of changed. */
function heldBy(
	{ records, folder }: VerbContext<Records>,
	path: string,
	read: ExperimentFile,
): ExperimentRecord | undefined {
	const found = experimentOfFile(records, path);
	return found && isSameExperiment(folder, found.setup, read)
		? found
		: undefined;
}

/** The file read against the project, the cases its experiment holds kept; `only`, those a dry run chose. */
export function plannedOf(
	context: VerbContext<Records>,
	path: string,
	only?: readonly string[],
) {
	const { records, folder } = context;
	const first = planOf(records, folder, path, undefined, only);
	const held = "plan" in first && heldBy(context, path, first.plan.read);
	if (!held)
		return {
			planned: withOriginalMovedSaid(records, path, first),
			held: undefined,
		};
	// T141: its pin went with it; measured from elsewhere now, it is another experiment (SH3-11), said
	if (
		held.state === "ended" &&
		Overview.finishedWordsOf(records, held) &&
		!Versions.isSameCommit(held.setup.original, first.plan.original)
	)
		return {
			planned: planOf(records, folder, path, undefined, only, held.n),
			held: undefined,
		};
	return {
		planned: planOf(records, folder, path, held.setup),
		held,
	};
}

/**
 * X-1: the file's original moved off the commit its experiment, still open, is measured from: another experiment, said
 * beside the original's line, the open one ending untouched, its verdicts judged against its own original.
 */
function withOriginalMovedSaid(
	records: Records,
	path: string,
	planned: Planned,
): Planned {
	if (!("plan" in planned)) return planned;
	const open = experimentOfFile(records, path);
	const { plan } = planned;
	if (
		!open ||
		open.state === "ended" ||
		Versions.isSameCommit(open.setup.original, plan.original)
	)
		return planned;
	const newest = records.experiments.list()[0]?.n ?? open.n;
	const said = `your file's original (${plan.original}) differs from ${experimentAddress(open.n)}'s (${open.setup.original.slice(0, 7)}): this starts ${experimentAddress(newest + 1)}; ${experimentAddress(open.n)} ends`;
	const [originalLine, ...rest] = plan.told;
	return {
		plan: {
			...plan,
			told: [...(originalLine ? [originalLine] : []), said, ...rest],
		},
	};
}
