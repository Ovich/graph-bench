// Of every case of an experiment, those a version was tried on and those it wasn't, with what the original has on each: the
// page's list and `show` count and say the same (runs-cases-waves#D28).
import type { PartlyJudged, UntriedCase } from "@graph-bench/contracts";
import { pairRowsOf } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { casesThere } from "./cases-picked";
import { casesSoFar } from "./conversations-there";
import { originalIn, referenceOf, samplesOf } from "./experiment-state";
import { itselfOf } from "./original-alone";
import { originalReplaysOf } from "./original-replays";
import { rubricsOf } from "./rubric-history";
import { isJudged, newestComparisonOf } from "./standing-comparison";
import { casesAskedOf, confirmingOn } from "./waves";

/** In the order they came, whatever the version; one asked of it is tried, its replays in or not. */
export function untriedOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): UntriedCase[] {
	const { n, setup } = experiment;
	const original = originalIn(records, experiment);
	const tried = new Set([
		...casesAskedOf(setup, version),
		...confirmingOn(setup, version).keys(),
	]);
	const untried = casesSoFar(records, experiment).filter(
		(each) => !tried.has(each.case),
	);
	if (!untried.length || version === original) return untried;
	const ofOriginal = Map.groupBy(
		originalReplaysOf(records, n, original).filter(({ a }) => a),
		(each) => each.case,
	);
	return untried.map((each): UntriedCase => {
		const its = ofOriginal.get(each.case);
		return its
			? {
					...each,
					original: its.some(
						({ judgedIn }) =>
							judgedIn && isJudged(records, judgedIn.comparison),
					)
						? "judged"
						: "replayed",
				}
			: each;
	});
}

/** The cases asked of a version whose replays are in, and those of them every question in force is answered on. */
const replayedAndJudged = (
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): { replayed: Set<string>; judged: Set<string> } =>
	records.keptUntilChanged(
		`cases judged of exp:${experiment.n}/${version}`,
		() => {
			const newest = newestComparisonOf(
				records,
				experiment,
				referenceOf(records, experiment, version),
				version,
			);
			const isInForce =
				newest?.setup.rubric === rubricsOf(experiment.setup).length;
			const rows = newest && isInForce ? pairRowsOf(records, newest) : [];
			const byCase = Map.groupBy(rows, (row) => row.case);
			return {
				replayed: new Set(
					samplesOf(records, experiment.n, version).map(
						({ caseName }) => caseName,
					),
				),
				judged: new Set(
					[...byCase].flatMap(([name, its]) =>
						its.every(({ readings }) => readings.every((each) => !each.pending))
							? [name]
							: [],
					),
				),
			};
		},
		"experiments",
	);

/** How far short of every case a version's judging is. The original is its own reference: only its cases can lack. */
export function partlyJudged(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): PartlyJudged | undefined {
	const { setup } = experiment;
	if (!setup.rubric.criteria.length) return undefined;
	const of = casesSoFar(records, experiment).length;
	const untried = untriedOf(records, experiment, version).length;
	if (version === originalIn(records, experiment))
		return untried && itselfOf(records, experiment)
			? { judged: of - untried, of, untried, unjudged: 0 }
			: undefined;
	const { replayed, judged } = replayedAndJudged(records, experiment, version);
	if (!replayed.size) return undefined;
	const lacking = casesAskedOf(setup, version).filter(
		(name) => !judged.has(name),
	);
	const unjudged = lacking.filter((name) => replayed.has(name)).length;
	return untried || unjudged
		? { judged: of - untried - lacking.length, of, untried, unjudged }
		: undefined;
}

/** `1 of 12 cases tried; 6 more ready: the original is judged on them; 5 just recorded`; none once it is judged on all. */
export function untriedText(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): string | undefined {
	const untried = untriedOf(records, experiment, version);
	const partly = partlyJudged(records, experiment, version);
	if (!untried.length && !partly?.unjudged) return undefined;
	const of = casesSoFar(records, experiment).length;
	const by = Map.groupBy(untried, ({ original }) => original ?? "none");
	const ready = by.get("judged")?.length ?? 0;
	const replayed = by.get("replayed")?.length ?? 0;
	const isOriginal = version === originalIn(records, experiment);
	const recorded = isOriginal ? 0 : (by.get("none")?.length ?? 0);
	return [
		`${of - untried.length} of ${of} cases tried`,
		...(ready
			? [`${ready} more ready: the original is judged on ${itOrThem(ready)}`]
			: []),
		...(replayed ? [`${replayed} the original ran on, not judged`] : []),
		...(recorded ? [`${recorded} just recorded`] : []),
		...(partly?.unjudged ? [`${partly.unjudged} replayed, not judged`] : []),
	].join("; ");
}

const itOrThem = (count: number) => (count === 1 ? "it" : "them");

/** The line that tries a version on the rest: a count's, else, where a line named them by hand, by their names. */
export function restLineOf(
	context: Pick<VerbContext<Records>, "records" | "folder">,
	experiment: ExperimentRecord,
	version: string,
): string | undefined {
	const untried = untriedOf(context.records, experiment, version);
	if (experiment.state === "ended" || !untried.length) return undefined;
	const drawn = new Set(casesThere(context, experiment, version).order);
	const against = experiment.setup.asked?.[version]?.against;
	return gbenchLine(
		"try",
		version,
		"--cases",
		untried.some((each) => drawn.has(each.case))
			? "all"
			: untried.map((each) => each.case).join(","),
		...(against ? ["--against", against] : []),
	);
}
