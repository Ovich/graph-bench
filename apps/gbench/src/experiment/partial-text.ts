// What a line says of a version tried on some of the cases alone: that others are there, the line that tries it on more, and
// what follows its verdict. Which cases those are is `reading/cases-tried.ts`'s.
import { gbenchLine } from "../lib/command-lines";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { casesThere } from "./reading/cases-listed";
import {
	isConfirmed,
	judgedOf,
	partlyJudged,
	pickedAmong,
	untriedOf,
} from "./reading/cases-tried";
import { casesAskedOf } from "./reading/waves";
import type { VersionVerdict } from "./verdict";
import { nextVersionOn } from "./work-folder";

/**
 * `partial: 2 of 16 cases, both picked. 14 more ready: the original is judged on them`; none once it is judged on all. Whoever reads a result on some cases must be told that others are there.
 */
export function partialText(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): string | undefined {
	const partly = partlyJudged(records, experiment, version);
	if (!partly) return undefined;
	const by = Map.groupBy(
		untriedOf(records, experiment, version),
		({ original }) => original ?? "none",
	);
	const [ready = 0, replayed = 0, untried = 0] = (
		["judged", "replayed", "none"] as const
	).map((has) => by.get(has)?.length);
	const lacks = [
		...(ready
			? [`${ready} more ready: the original is judged on ${itOrThem(ready)}`]
			: []),
		...(replayed ? [`${replayed} the original ran on, not judged`] : []),
		...(untried ? [`${untried} it has not run on`] : []),
		...(partly.unjudged ? [`${partly.unjudged} replayed, not judged`] : []),
	].join("; ");
	return `partial: ${judgedOf(partly)}${pickedAmong(experiment, version)}. ${lacks}`;
}

/** How many more cases a version tried on few is offered at first. */
const MORE_AT_FIRST = 6;

const itOrThem = (count: number) => (count === 1 ? "it" : "them");

/**
 * The line that tries a version on more: `MORE_AT_FIRST` more while it was asked fewer than that, then every one left; those
 * a line named by hand, by their names (runs-cases-waves#D29).
 */
export function restLineOf(
	context: Pick<VerbContext<Records>, "records" | "folder">,
	experiment: ExperimentRecord,
	version: string,
): string | undefined {
	const { records } = context;
	const untried = untriedOf(records, experiment, version);
	if (
		experiment.state === "ended" ||
		!untried.length ||
		isConfirmed(records, experiment, version)
	)
		return undefined;
	const { order } = casesThere(records, experiment, version);
	const drawn = new Set(order);
	const { setup } = experiment;
	const asked = casesAskedOf(setup, version).length;
	const more = asked + MORE_AT_FIRST;
	const against = setup.asked?.[version]?.against;
	return gbenchLine(
		"try",
		version,
		"--cases",
		untried.some((each) => drawn.has(each.case))
			? asked < MORE_AT_FIRST && order.length > more
				? String(more)
				: "all"
			: untried.map((each) => each.case).join(","),
		...(against ? ["--against", against] : []),
	);
}

/**
 * What follows a verdict, in order: tried on few, more cases first (runs-cases-waves#D29); then what to read of it, the
 * reasons behind each no, then the case it lost most on, before another is written; the rest where it gained; else the next
 * version, then the rest. An older version's rest comes last. A second line to read takes the place of the next version's
 * where `how` says it, as `try` does; `show`, which doesn't, has room for it.
 */
export function nextOfPartial(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	{ version, questions, lost }: VersionVerdict,
	{ isShown = false } = {},
): { lines: string[]; how?: string } {
	const built = nextVersionOn(context, version);
	const rest = restLineOf(context, experiment, version);
	const [most] = lost;
	const hasNo = questions.some((each) => each.hasNo);
	const reads = [
		...(hasNo ? [gbenchLine("show", version, "--no")] : []),
		...(most ? [gbenchLine("show", `${version}/${most.case}`)] : []),
	];
	const isNewest = experiment.setup.versions.at(-1) === version;
	const partly = partlyJudged(context.records, experiment, version);
	const isFew =
		isNewest && partly !== undefined && partly.judged < MORE_AT_FIRST;
	const isHowSaid = rest ? isNewest && !isFew : !most;
	const atLeast = most ? 1 : 0;
	const isInItsPlace =
		!isShown &&
		isHowSaid &&
		built.how.includes(built.line) &&
		reads.length > atLeast;
	const own = [
		...reads.slice(0, atLeast + Number(isShown ? hasNo : isInItsPlace)),
		...((most && !isHowSaid) || isInItsPlace ? [] : [built.line]),
	];
	const isRestFirst =
		isFew ||
		(isNewest && !most && questions.some(({ says }) => says === "better"));
	return {
		lines: !rest ? own : isRestFirst ? [rest, ...own] : [...own, rest],
		...(isHowSaid ? { how: built.how } : {}),
	};
}
