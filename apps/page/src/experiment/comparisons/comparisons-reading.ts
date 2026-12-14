// What the bench says of an experiment's comparisons, as the page asks it: a version's name, the decision a line stands
// on, the lines of the list. Every number comes worked out: nothing here adds, subtracts or averages.
import {
	type Comparison,
	type ComparisonDetail,
	type ExperimentComparisons,
	type ExperimentDetail,
	type ExperimentVersion,
	NO_OTHER_JUDGE,
	type VersionDecision,
	type VersionKey,
} from "@graph-bench/contracts";
import { useVersionedRead } from "../../lab";
import { countOf } from "../../lib/amount-words";
import { momentWordsOf } from "../../lib/local-time";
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
/** Brought in as it is, with no version it was made from: what changed in it is not on record. */
export const isUnchanged = (
	held: ExperimentComparisons,
	row: IdeaRow,
): boolean => {
	const version = versionOfRow(held, row);
	return !!row.idea && !!version && !version.from && !version.changes.length;
};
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

/** The versions as they were made, the newest first: a later answer to an older one moves none. */
export const inOrderMade = (
	held: ExperimentComparisons,
	rows: IdeaRow[],
): IdeaRow[] => {
	const madeAt = (row: IdeaRow) => versionOfRow(held, row)?.at ?? row.at;
	return rows.toSorted((one, other) =>
		madeAt(other).localeCompare(madeAt(one)),
	);
};

/** Of the comparisons listed in a version's pane, when the last one was. */
export const lastMetAt = (
	held: ExperimentComparisons,
	row: IdeaRow,
): string | undefined => {
	const key = versionOfRow(held, row)?.key;
	const met = (side: "a" | "b") =>
		held.comparisons.findLast(
			(each) => each.kind !== "same" && each[side] === key,
		);
	return (met("b") ?? met("a"))?.at;
};

/** What waits for the human, newest first: a later decision on the same version takes its place. */
export const waitingOf = (held: ExperimentComparisons): VersionDecision[] =>
	held.decisions
		.filter(
			(decision) =>
				decision.waits && decisionOf(held, decision.version) === decision,
		)
		.reverse();

/** Who judged it: never the agent that wrote the version. */
export const judgesOf = ({ judges, human }: Comparison): string =>
	`${countOf(judges.of, "judge")}, blind${human?.found ? ", and human" : ""}`;

/** The same on a line: `3 judges`, `3 + human`. */
export const judgesWordOf = ({ judges, human }: Comparison): string =>
	human?.found ? `${judges.of} + human` : countOf(judges.of, "judge");

export const BEING_JUDGED = "being judged";
const QUIET_AFTER_MS = 10 * 60_000;

/** How far its judges are; since when, once ten minutes brought no new pick: worked out as it is drawn, by no clock. */
export function progressOf(
	{ at, judges, human, lastPickAt = at }: Comparison,
	now = Date.now(),
): string {
	// its human judge is told apart, by how many they have left
	if (human) return "";
	const words =
		judges.of > 1 ? [`${judges.count} of ${judges.of} judges done`] : [];
	if (now - Date.parse(lastPickAt) > QUIET_AFTER_MS)
		words.push(`since ${momentWordsOf(at)}`);
	return words.join(", ");
}

/** The finished comparison whose judges read its answers: the newest of those with the most, a human among them first. */
function readIn(
	held: ExperimentComparisons,
	key: VersionKey,
): Comparison | undefined {
	const weightOf = ({ judges, human }: Comparison) =>
		judges.of + (human?.found ? 100 : 0);
	return held.comparisons
		.filter(
			({ a, b, kind, numbers }) =>
				numbers && kind !== "same" && (a === key || b === key),
		)
		.toSorted((one, other) => weightOf(other) - weightOf(one))[0];
}

/** Its judges are out, and none has read it before. */
export const beingJudgedOf = (
	held: ExperimentComparisons,
	version: ExperimentVersion,
): Comparison | undefined =>
	readIn(held, version.key)
		? undefined
		: held.comparisons.find((each) => each.a === version.key && !each.numbers);

/** Its decisions were filed before they had to say what they rest on, and nothing was compared since. */
const isBeforeTheRule = (held: ExperimentComparisons): boolean =>
	held.comparisons.length === 0 &&
	held.decisions.some((decision) => decision.basis.on === "recorded");

/** With whether its experiment ended. */
export type Held = ExperimentComparisons & { isEnded?: boolean };

/** Who read its answers and judged them, whatever a decision rests on; what is on record of an old one; or that nobody did. */
export function judgedByOf(held: Held, version: ExperimentVersion): string {
	const read = readIn(held, version.key);
	if (read) return judgesOf(read);
	if (beingJudgedOf(held, version)) return BEING_JUDGED;
	if (version.judged?.on === "peer") return `${version.judged.by}'s verdict`;
	const basis = decisionOf(held, version.key)?.basis;
	if (basis?.on === "recorded") return basis.judged;
	// marked by another before decisions had to say what they rest on, and nobody decided on it
	if (version.judged?.on === "recorded") return version.judged.judged;
	// one that ended is judged by nobody any more
	if (!isBeforeTheRule(held) && !held.isEnded) return "not judged yet";
	return version.key === ORIGINAL ? "" : NO_OTHER_JUDGE;
}
export function judgedByKeyOf(held: Held, key: VersionKey) {
	const version = held.versions.find((each) => each.key === key);
	return version && judgedByOf(held, version);
}
/** How far its judges are, or how many of its answers a judge has read while that is some and not all. */
export function judgedSoFarOf(
	held: ExperimentComparisons,
	version: ExperimentVersion,
): string | undefined {
	const { answers, answersJudged } = version;
	const running = beingJudgedOf(held, version);
	if (running) return progressOf(running);
	return answersJudged > 0 && answersJudged < answers
		? `${answersJudged} of ${countOf(answers, "answer")} judged`
		: undefined;
}

/** The versions of which no judge but their author is on record; the original is nobody's work to judge, so in neither number. */
export function withNoOtherJudge(held: ExperimentComparisons) {
	const made = held.versions.filter((version) => version.key !== ORIGINAL);
	return {
		count: made.filter(
			(version) => judgedByOf(held, version) === NO_OTHER_JUDGE,
		).length,
		of: made.length,
	};
}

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

/**
 * Its pairs, read when it is opened and kept: a finished comparison changes only with a human who judges it, one under
 * way only as a judge answers.
 */
export const useComparisonDetail = ({
	n,
	numbers,
	judges,
	human,
}: Comparison) =>
	useVersionedRead<ComparisonDetail>(
		comparisonPathOf(n),
		numbers ? `finished ${human?.found?.at ?? ""}` : `${judges.count}`,
	);

export const comparisonPathOf = (n: number): string => `/api/comparisons/${n}`;
