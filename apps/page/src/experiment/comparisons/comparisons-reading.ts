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
import { type ContextSide, useVersionedRead } from "../../lab";
import { countOf } from "../../lib/amount-words";
import { momentWordsOf } from "../../lib/local-time";
import { useReadJson } from "../../lib/use-read-json";
import type { CallLane, IdeaRow } from "../idea-rows";

/** `original`, or `v12`; one just sent has none until the bench is read again. */
export function numberOf(held: ExperimentComparisons, key: VersionKey): string {
	if (key === ORIGINAL) return "original";
	const n = held.versions.find((version) => version.key === key)?.number;
	return n === undefined ? "v…" : `v${n}`;
}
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

/** A decision filed with no comparison, on a version an imported comparison judged: it stands on that one's row. */
const importedFor = (held: ExperimentComparisons, decision: VersionDecision) =>
	held.comparisons.find(
		(each) => each.kind === "imported" && each.a === decision.version,
	);

/** Newest first; a decision stands on the comparison it was filed on, an old one on the imported one of its version. */
export const rowsOf = (held: ExperimentComparisons): ComparisonRow[] =>
	held.comparisons
		.map((comparison) => ({
			key: `compare:${comparison.n}`,
			at: comparison.at,
			comparison,
			decision: held.decisions.findLast(
				(decision) =>
					decision.comparison === comparison.n ||
					(decision.comparison === undefined &&
						importedFor(held, decision) === comparison),
			),
		}))
		.sort((a, b) => (a.at < b.at ? 1 : -1));

/** Decisions of before comparisons that no imported comparison stands for, each version's last. */
export const earlierDecisionsOf = (held: ExperimentComparisons) =>
	held.decisions.filter(
		(decision) =>
			decision.comparison === undefined &&
			!importedFor(held, decision) &&
			decisionOf(held, decision.version) === decision,
	);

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

/** What waits for the human, newest first: a later decision on the same version takes its place. */
export const waitingOf = (held: ExperimentComparisons): VersionDecision[] =>
	held.decisions
		.filter(
			(decision) =>
				decision.waits && decisionOf(held, decision.version) === decision,
		)
		.reverse();

/** Who judged it: never the agent that wrote the version. */
export const judgesOf = ({
	judges,
	calibration,
	imported,
}: Comparison): string =>
	imported
		? importedWords(imported)
		: `${countOf(judges.of, "judge")}, blind${calibration?.found ? ", and human" : ""}`;
/** `imported · judged outside the bench · sonnet-judge-v5`. */
export const importedWords = ({
	judge,
	blind,
}: NonNullable<Comparison["imported"]>): string =>
	`imported · judged outside the bench · ${judge}${blind ? "" : ", not blind"}`;

/** The same on a line: `3 judges`, `3 + human`. */
export const judgesWordOf = ({
	judges,
	calibration,
	imported,
}: Comparison): string =>
	imported
		? "imported"
		: calibration?.found
			? `${judges.of} + human`
			: countOf(judges.of, "judge");

export const BEING_JUDGED = "being judged";
const QUIET_AFTER_MS = 10 * 60_000;

/** How far its judges are; since when, once ten minutes brought no new pick: worked out as it is drawn, by no clock. */
export function progressOf(
	{ at, judges, calibration, lastPickAt = at }: Comparison,
	now = Date.now(),
): string {
	// its human judge is told apart, by how many they have left
	if (calibration) return "";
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
	const weightOf = ({ judges, calibration }: Comparison) =>
		judges.of + (calibration?.found ? 100 : 0);
	return held.comparisons
		.filter(
			({ a, b, kind, numbers }) =>
				numbers && kind !== "selfCheck" && (a === key || b === key),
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
	// the baseline is what others are measured against: nothing to judge on its own row
	if (version.key === ORIGINAL) return "";
	// one that ended is judged by nobody any more
	if (!isBeforeTheRule(held) && !held.isEnded) return "unjudged";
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
		? `${answersJudged} of ${countOf(answers, "sample")} judged`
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
	calibration,
}: Comparison) =>
	useVersionedRead<ComparisonDetail>(
		comparisonPathOf(n),
		numbers ? `finished ${calibration?.found?.at ?? ""}` : `${judges.count}`,
	);

export const comparisonPathOf = (n: number): string => `/api/comparisons/${n}`;

/** What new versions were compared with, one after the other: the original, then each that was kept, or named by the agent. */
export function baselinesOf(
	held: ExperimentComparisons,
): { version: VersionKey; at: string; decision?: VersionDecision }[] {
	const { reference } = held;
	const kept = held.decisions
		.filter(
			(decision) =>
				decision.kind === "keep" &&
				!decision.waits &&
				decisionOf(held, decision.version) === decision,
		)
		.map((decision) => ({
			version: decision.version,
			at: decision.at,
			decision,
		}));
	const named =
		reference.by === "against" && reference.version !== ORIGINAL
			? [{ version: reference.version, at: reference.at ?? "" }]
			: [];
	return [
		{ version: ORIGINAL, at: "" },
		...[...kept, ...named].sort((a, b) => a.at.localeCompare(b.at)),
	];
}

/**
 * What a version's request to a case can be read beside: the baseline of its time, of a baseline the one before it; what it
 * was made from; the original. Each once.
 */
export function sidesOf(
	held: ExperimentComparisons,
	rows: IdeaRow[],
	row: IdeaRow,
	lane: CallLane,
): ContextSide[] {
	const version = versionOfRow(held, row);
	if (!version || version.key === ORIGINAL) return [];
	const baselines = baselinesOf(held);
	const own = baselines.findIndex((each) => each.version === version.key);
	const before =
		baselines[own - 1] ?? baselines.findLast((each) => each.at < version.at);
	const { reference } = held;
	const role =
		before?.version === reference.version
			? "baseline"
			: `baseline ${version.key === reference.version ? "before" : "then"}`;
	const keys = [before?.version, version.from, ORIGINAL];
	return keys.flatMap((key, at) => {
		if (!key || keys.indexOf(key) !== at) return [];
		const words = [
			numberOf(held, key),
			at === 0 && role,
			at === 1 && "its parent",
		]
			.filter(Boolean)
			.join(", ");
		// what it was made from is on its own record
		if (key === version.from) return [{ words }];
		const variant =
			key === ORIGINAL
				? lane.lab
				: rowOfVersion(held, rows, key)?.lanes.find(
						({ lab, address }) =>
							lab === lane.lab || (address && address === lane.address),
					)?.variant;
		return variant ? [{ words, variant }] : [];
	});
}
