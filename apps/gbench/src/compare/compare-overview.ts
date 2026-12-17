// An experiment as its versions, comparisons and decisions (the compare spec §5): one read for the page, and the lines
// `show exp:` gives the agent from it.
import {
	type Comparison,
	type ExperimentComparisons,
	type ExperimentVersion,
	NO_OTHER_JUDGE,
	type VersionDecision,
} from "@graph-bench/contracts";
import {
	Experiment,
	type ExperimentContext,
	type HeldVersion,
	ORIGINAL,
} from "../experiment";
import { type ExperimentRecord, isJudged } from "../records";
import { calibrationSummaryOf } from "./calibration";
import { addressOf } from "./compare-pairs";
import { comparisonOf } from "./compare-reads";

/** `GET /api/experiments/:id/comparisons`; read once between two writes. */
export const comparisonsIn = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): ExperimentComparisons =>
	context.records.kept(`comparisons in ${experiment.id}`, () =>
		readComparisonsIn(context, experiment),
	);

function readComparisonsIn(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): ExperimentComparisons {
	const { records } = context;
	const comparisons = records.comparisons
		.of(experiment.id)
		.map((each) => comparisonOf(context, each))
		.reverse();
	const reference = Experiment.reference(context, experiment);
	const decisions = decisionsIn(context, experiment);
	const fromStart = Experiment.confirmation(
		context,
		experiment,
		reference.version,
	)?.by.at(-1)?.n;
	const proposed = Experiment.rubricProposed(experiment);
	const calibration = calibrationSummaryOf(context, experiment);
	return {
		reference,
		...(fromStart ? { fromStart } : {}),
		versions: versionsIn(context, experiment, comparisons, decisions),
		comparisons,
		decisions,
		versionsCompared: Experiment.compared(context, experiment),
		rubrics: Experiment.rubrics(experiment),
		...(proposed ? { rubricProposed: proposed } : {}),
		...(calibration ? { calibration } : {}),
	};
}

function decisionsIn(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): VersionDecision[] {
	const filed = context.records.verdicts
		.of(experiment.id)
		.flatMap((verdict) => {
			const version = Experiment.version(context, experiment, verdict.variant);
			return verdict.by === "agent" && verdict.kind !== "ask" && version
				? [{ verdict, kind: verdict.kind, version: version.key }]
				: [];
		});
	return filed.map(({ verdict, kind, version }, at) => {
		// a later decision on the version, or the end: no one is waited on
		const isOver =
			experiment.ended !== undefined ||
			filed.slice(at + 1).some((later) => later.version === version);
		const isKeep =
			Experiment.keeps(context, experiment, version).at(-1)?.seq ===
			verdict.seq;
		const confirmation =
			isKeep && Experiment.confirmation(context, experiment, version);
		const basis = Experiment.basis(context, experiment, verdict);
		const held = Experiment.versions(context, experiment).get(version);
		const start =
			isKeep && held && Experiment.besideKeep(context, experiment, held, basis);
		return {
			version,
			variant: verdict.variant,
			kind: kind === "next" ? "go on" : kind,
			...(verdict.state === "waiting" && !isOver ? { waits: true } : {}),
			words: verdict.what,
			...(verdict.agreedWords ? { humanWords: verdict.agreedWords } : {}),
			basis,
			...(start ? { start } : {}),
			...(verdict.comparison ? { comparison: verdict.comparison } : {}),
			...(confirmation ? { confirmation } : {}),
			at: verdict.at,
		};
	});
}

/** What its answers cost; null while one of them has no price. */
/** What its sends under this experiment cost: a version sent under several counts in each its own. */
function costOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	{ variants }: HeldVersion,
): Pick<ExperimentVersion, "cost"> {
	const names = new Set(variants.map(({ name }) => name));
	const tries = Experiment.rounds(context, experiment.id)
		.filter(({ variant }) => names.has(variant))
		.flatMap(({ held }) => held);
	const isUnpriced = ({ status, cost }: (typeof tries)[number]) =>
		status === "answered" && cost === undefined;
	return {
		cost: tries.some(isUnpriced)
			? null
			: tries.reduce((sum, { cost = 0 }) => sum + cost, 0),
	};
}

function versionsIn(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	comparisons: readonly Comparison[],
	decisions: readonly VersionDecision[],
): ExperimentVersion[] {
	const { records } = context;
	// every answer a judge read, whatever the comparison: a pair that needed none has no file
	const judged = new Map(
		records.comparisons
			.of(experiment.id)
			.flatMap((each) => records.comparisons.pairsOf(each.id))
			.filter((pair) => pair.file !== undefined && isJudged(pair))
			.flatMap(({ a, b }) => [a, b])
			.map((side) => [addressOf(side), side]),
	);
	const opinions = records.verdicts.of(experiment.id);
	const versions = [...Experiment.versions(context, experiment).values()].map(
		(version): ExperimentVersion => {
			const names = new Set(version.variants.map(({ name }) => name));
			const { newest } = version;
			const from =
				newest.parent &&
				Experiment.version(context, experiment, newest.parent)?.key;
			const held = Experiment.judgments(context, experiment, version);
			// who judged it: a judge that read it, a look too, before what a script counted
			const strongest =
				held.find((each) => each.on === "comparison" && !each.look) ??
				held.find(({ on }) => on === "comparison") ??
				held[0];
			const known = Experiment.recordedJudge(context, experiment, newest.name);
			const isOld =
				known !== NO_OTHER_JUDGE ||
				decisions.some(
					({ version: key, basis }) =>
						key === version.key && basis.on === "recorded",
				);
			const ownOf = (kind: Comparison["kind"]) =>
				comparisons.find(
					(each) =>
						each.a === version.key &&
						each.numbers &&
						each.kind === kind &&
						!each.fromStart,
				);
			const ofItsKind = ownOf("full") ?? ownOf("look") ?? ownOf("imported");
			return {
				key: version.key,
				name: version.name,
				...(version.number === undefined ? {} : { number: version.number }),
				variant: newest.name,
				...(from ? { from } : {}),
				changes: newest.changes,
				at: version.variants[0]?.created ?? "",
				cases: version.cases.size,
				answers: version.variants.reduce(
					(sum, { name }) => sum + records.tries.answeredOf(name).count,
					0,
				),
				...costOf(context, experiment, version),
				answersJudged: [...judged.values()].filter(({ variant }) =>
					names.has(variant),
				).length,
				checks: Experiment.counts(context, experiment, version),
				opinions: opinions.flatMap(({ by, variant, kind, what, at }) =>
					by !== "agent" && names.has(variant) && kind !== "ask"
						? [
								{
									by: by.peer,
									kind: kind === "next" ? "go on" : kind,
									words: what,
									at,
								},
							]
						: [],
				),
				...(strongest
					? { judged: strongest }
					: isOld
						? { judged: { on: "recorded", judged: known } }
						: {}),
				...(ofItsKind ? { comparison: ofItsKind.n } : {}),
			};
		},
	);
	return versions.sort(
		(one, other) =>
			Number(other.key === ORIGINAL) - Number(one.key === ORIGINAL),
	);
}
