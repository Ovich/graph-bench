// What the bench says of an experiment's comparisons, as the page asks it: a version's name, the decision a line stands
// on, the lines of the list. Every number comes worked out: nothing here adds, subtracts or averages.
import type {
	Comparison,
	ComparisonDetail,
	ExperimentComparisons,
	ExperimentDetail,
	ExperimentVersion,
	VersionDecision,
	VersionKey,
} from "@graph-bench/contracts";
import { useVersionedRead } from "../../lab";
import { countOf } from "../../lib/amount-words";
import { useReadJson } from "../../lib/use-read-json";
import type { IdeaRow } from "../idea-rows";

export const nameOf = (held: ExperimentComparisons, key: VersionKey): string =>
	held.versions.find((version) => version.key === key)?.name ??
	// one that was never sent under the experiment is no version of it
	(key === ORIGINAL ? "the original" : key);

/** The version a row of tries is; the original's by its key, the others by the variant they were sent as. */
export const versionOfRow = (held: ExperimentComparisons, row: IdeaRow) =>
	held.versions.find((version) =>
		row.idea
			? row.variants.includes(version.variant)
			: version.key === ORIGINAL,
	);
export const rowOfVersion = (
	held: ExperimentComparisons,
	rows: IdeaRow[],
	key: VersionKey,
): IdeaRow | undefined =>
	rows.find((row) => versionOfRow(held, row)?.key === key);
export const ORIGINAL: VersionKey = "original";

/** A line of the list: a comparison with the decision that stands on it, or a decision that stands on none. */
export interface ComparisonRow {
	key: string;
	at: string;
	comparison?: Comparison;
	decision?: VersionDecision;
}

/** Newest first. */
export const rowsOf = (held: ExperimentComparisons): ComparisonRow[] =>
	[
		...held.comparisons.map((comparison) => ({
			key: `compare:${comparison.n}`,
			at: comparison.at,
			comparison,
			decision: held.decisions.findLast(
				(decision) => decision.comparison === comparison.n,
			),
		})),
		...held.decisions
			.filter((decision) => decision.comparison === undefined)
			.map((decision) => ({
				key: `decision:${decision.version}:${decision.at}`,
				at: decision.at,
				decision,
			})),
	].sort((a, b) => (a.at < b.at ? 1 : -1));

export const decisionOf = (
	held: ExperimentComparisons,
	version: VersionKey,
): VersionDecision | undefined =>
	held.decisions.findLast((decision) => decision.version === version);

/** What waits for the person, newest first: a later decision on the same version takes its place. */
export const waitingOf = (held: ExperimentComparisons): VersionDecision[] =>
	held.decisions
		.filter(
			(decision) =>
				decision.waits && decisionOf(held, decision.version) === decision,
		)
		.reverse();

/** Who judged it: never the agent that wrote the version. */
export const judgesOf = ({ judges }: Comparison): string =>
	`${countOf(judges.of, "judge")}, blind`;

/** Said of what was decided before a version needed another judge than its author. */
export const NO_OTHER_JUDGE = "no other judge on record";

/** Its decisions were filed before they had to say what they rest on, and nothing was compared since. */
const isBeforeTheRule = (held: ExperimentComparisons): boolean =>
	held.comparisons.length === 0 &&
	held.decisions.some((decision) => decision.basis.on === "recorded");

/** Who judged a version, from the strongest judgment it has; what is on record of an old one; or that nobody has. */
export function judgedByOf(
	held: ExperimentComparisons,
	version: ExperimentVersion,
): string {
	const { judged } = version;
	switch (judged?.on) {
		case "comparison": {
			const comparison = held.comparisons.find((each) => each.n === judged.n);
			return comparison ? judgesOf(comparison) : `compare:${judged.n}`;
		}
		case "script":
			return `a script's count: ${judged.check} ${judged.count} of ${judged.of}`;
		case "peer":
			return `${judged.by}'s verdict`;
		case "person":
			return "you";
		case "no answer":
			return "it never answered";
	}
	const running = held.comparisons.find(
		(each) => each.a === version.key && !each.numbers,
	);
	if (running)
		return `${running.judges.count} of ${countOf(running.judges.of, "judge")}`;
	const basis = decisionOf(held, version.key)?.basis;
	if (basis?.on === "recorded") return basis.judged;
	return isBeforeTheRule(held) ? NO_OTHER_JUDGE : "not judged yet";
}
export function judgedByKeyOf(held: ExperimentComparisons, key: VersionKey) {
	const version = held.versions.find((each) => each.key === key);
	return version && judgedByOf(held, version);
}
/** How many of its answers a judge has read, while that is some and not all. */
export const answersJudgedOf = ({
	answers,
	answersJudged,
}: ExperimentVersion) =>
	answersJudged > 0 && answersJudged < answers
		? `${answersJudged} of ${countOf(answers, "answer")} judged`
		: undefined;

/** The versions of which no judge but their author is on record. */
export const withNoOtherJudge = (held: ExperimentComparisons): number =>
	held.versions.filter(
		(version) => judgedByOf(held, version) === NO_OTHER_JUDGE,
	).length;

/** Kept on a comparison that could not tell the two apart: it must never look like a proof. */
export function isKeptUncertain(
	held: ExperimentComparisons,
	decision: VersionDecision,
): boolean {
	const { basis } = decision;
	return (
		decision.kind === "keep" &&
		!decision.waits &&
		basis.on === "comparison" &&
		held.comparisons.find((each) => each.n === basis.n)?.numbers?.verdict ===
			"not certain"
	);
}

/**
 * The experiment's comparisons, read again only when the bench says they changed: a try that is answered changes none, so
 * an act of the agent costs no second read.
 */
export function useComparisons(experiment: ExperimentDetail) {
	const { comparisonsAt } = experiment;
	return useReadJson<ExperimentComparisons>(
		comparisonsAt === undefined
			? undefined
			: `/api/experiments/${encodeURIComponent(experiment.id)}/comparisons`,
		comparisonsAt ?? "",
	);
}

/** Its pairs, read once when it is opened: a finished comparison never changes. */
export const useComparisonDetail = (n: number) =>
	useVersionedRead<ComparisonDetail>(comparisonPathOf(n), "finished");

export const comparisonPathOf = (n: number): string => `/api/comparisons/${n}`;

/** `+0.8`, `−0.4`, `0.0`: grade points. */
export const signedOf = (points: number): string =>
	`${points <= -0.05 ? "−" : points < 0.05 ? "" : "+"}${Math.abs(points).toFixed(1)}`;
