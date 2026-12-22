// `gbench set-aside <version>… [--undo]`: versions that led nowhere set aside, and brought back. One set aside keeps its
// replays and its last results, and is read as before; it is never judged again when the questions, a reader or a check
// change, never the best, never confirmed. A version built on it keeps its comparison with it, and its replays.
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { originalIn } from "./experiment-state";
import { Overview } from "./overview";
import { Stopped } from "./replays";
import { rubricsOf } from "./rubric-history";

/** The versions an experiment set aside. */
export const setAsideIn = ({ setup }: Pick<ExperimentRecord, "setup">) =>
	new Set(setup.setAside ?? []);

/** The questions a version's results were last judged on, by their number; none while it has none. */
export function judgedOnOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): number | undefined {
	const original = originalIn(records, experiment);
	return records.comparisons
		.of(experiment.n)
		.findLast(
			({ setup }) => setup.a === original && setup.b === version && !setup.set,
		)?.setup.rubric;
}

/** `try` or `finish` of a version set aside: refused, with the line that brings it back. */
export function refuseSetAside(
	experiment: Pick<ExperimentRecord, "setup">,
	version: string,
): void {
	if (setAsideIn(experiment).has(version))
		throw new Stopped(
			`${version} is set aside: it is neither judged again nor confirmed while it is`,
			[gbenchLine("set-aside", version, "--undo")],
		);
}

/** `set aside: v3, v4`, or nothing. */
export const setAsideLines = (experiment: ExperimentRecord): string[] => {
	const names = [...setAsideIn(experiment)];
	return names.length ? [`  set aside: ${names.join(", ")}`] : [];
};

export async function setAsideVerb(
	context: VerbContext<Records>,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const { records } = context;
	const isUndo = request.flags.undo === true;
	const names = [...new Set(request.args)];
	const [experiment] = records.experiments.list();
	if (!names.length || !experiment)
		return refused(
			context,
			"set-aside",
			names.length
				? "no experiment to set a version aside in"
				: "set-aside takes the versions: gbench set-aside <version>… [--undo]",
			[names.length ? "gbench start --help" : "gbench show"],
		);
	const original = originalIn(records, experiment);
	const isIn = new Set(experiment.setup.versions);
	const before = setAsideIn(experiment);
	const unknown = names.filter((name) => !isIn.has(name));
	if (unknown.length)
		return refused(
			context,
			"set-aside",
			`no version ${unknown.join(", ")} in exp:${experiment.n}; its versions: ${experiment.setup.versions.join(", ")}`,
			["gbench show"],
		);
	if (names.includes(original))
		return refused(
			context,
			"set-aside",
			`the original is not set aside: every version is measured against it`,
			["gbench show"],
		);
	const underWay = isUndo ? [] : underWayOf(records, experiment, names);
	if (underWay.length)
		return refused(
			context,
			"set-aside",
			`${underWay.join(", ")} ${underWay.length > 1 ? "are" : "is"} being replayed or judged now: set aside once that line has ended`,
			["gbench show"],
		);
	const now = new Set(before);
	for (const name of names) isUndo ? now.delete(name) : now.add(name);
	records.experiments.setup(experiment.n, {
		...experiment.setup,
		setAside: experiment.setup.versions.filter((name) => now.has(name)),
	});
	const held = records.experiments.get(experiment.n) as ExperimentRecord;
	const left = [...setAsideIn(held)];
	const standing = left.length
		? `set aside now: ${left.join(", ")}`
		: "none set aside now";
	if (!isUndo)
		return answerOf(
			context,
			"set-aside",
			[
				`${standing}. Kept, read as before, never judged again when the questions, a reader or a check change, never the best nor confirmed; gbench set-aside <version> --undo brings one back`,
			].join("\n"),
			["gbench show"],
			EXIT.done,
			{ setAside: left },
		);
	const rubric = rubricsOf(held.setup).length;
	const behind = names.filter((name) => {
		const on = judgedOnOf(records, held, name);
		return on !== undefined && on < rubric;
	});
	const line = gbenchLine(
		"start",
		pathFromCaller(context, held.setup.file.path),
	);
	return answerOf(
		context,
		"set-aside",
		[
			`${names.join(", ")} back. ${standing}`,
			behind.length
				? `  ${behind.map((name) => `${name} was judged on questions ${judgedOnOf(records, held, name)}`).join(", ")}; questions ${rubric} are in force: ${line} judges ${behind.length > 1 ? "them" : "it"} on them from the replays kept, no new replay`
				: `  ${names.length > 1 ? "their" : "its"} results are on the questions in force: nothing to judge again`,
		].join("\n"),
		[behind.length ? line : gbenchLine("show", names[0] as string)],
		EXIT.done,
		{ setAside: left, judgedAgain: behind },
	);
}

/** Those of the versions a line is replaying or judging now. */
function underWayOf(
	records: Records,
	{ n }: ExperimentRecord,
	names: readonly string[],
): string[] {
	const shown = Overview.of(records).experiments.find((each) => each.n === n);
	return names.filter((name) =>
		shown?.versions.some((each) => each.name === name && each.progress),
	);
}
