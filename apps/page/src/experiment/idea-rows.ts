// What the Experiments page draws, derived from what the instance serves: each idea with its tries and, on the same
// recorded calls, the original prompt's; the counts per check; the original prompt as a row of its own. Nothing is
// judged here: shares, medians and counts.
import {
	type ExperimentDetail,
	type ExperimentIdea,
	type ExperimentRound,
	ideasOf,
	type LabDetail,
	type LabTry,
} from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { readPathsOf } from "../lab";
import { readJson } from "../lib/read-json";
import type { VariantChange, VariantRef } from "./changes";
import { ideaTitleOf, isBaselineIdea } from "./idea-parts";

/** Passed, of how many graded. */
export type Count = [pass: number, graded: number];

/** One recorded call an idea was tried on: its tries, and the original prompt's on that call. */
export interface CallLane {
	lab: string;
	variant: string;
	/** `<graph>/<run>/<0164>`, absent for a lab written by hand. */
	address?: string;
	name: string;
	own: LabTry[];
	original: LabTry[];
	/** What the agent asked its replies, and their answers. */
	asks: LabTry[];
	/** The paths the agent read of its replies, when it read a part of them. */
	reads: string[];
	/** By how many tokens what was sent differs from the recorded call, when something is missing from it. */
	differsBy?: number;
	counts: Map<string, Count>;
	originalCounts: Map<string, Count>;
}

export interface IdeaRow {
	/** Its first variant: what the page's address names. */
	key: string;
	/** The agent's reason; with none, the first line its edit added or removed. */
	title: string;
	variants: string[];
	/** Absent for the original prompt. */
	idea?: ExperimentIdea;
	lanes: CallLane[];
	tries: LabTry[];
	original: LabTry[];
	counts: Map<string, Count>;
	originalCounts: Map<string, Count>;
	tryCount: number;
	cost: number;
	/** When its newest try was sent. */
	at: string;
}

/** Every lab of the experiment, read once each at every live seq; the last read kept while the next comes. */
export function useLabs(
	names: string[],
	liveSeq: number,
): Map<string, LabDetail> {
	const [labs, setLabs] = useState<Map<string, LabDetail>>(new Map());
	const key = names.join("\n");
	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads them again (see-graph#D25).
	useEffect(() => {
		let current = true;
		Promise.all(
			key
				.split("\n")
				.filter(Boolean)
				.map((name) =>
					readJson<LabDetail>(`/api/labs/${encodeURIComponent(name)}`),
				),
		).then((readings) => {
			if (!current) return;
			setLabs(
				new Map(
					readings.flatMap((reading) =>
						"value" in reading ? [[reading.value.name, reading.value]] : [],
					),
				),
			);
		});
		return () => {
			current = false;
		};
	}, [key, liveSeq]);
	return labs;
}

const isTry = (round: { kind: string }) => round.kind === "try";

function triesOf(lab: LabDetail | undefined, rounds: ExperimentRound[]) {
	const under = new Set(
		rounds.filter(isTry).map((round) => `${round.variant}#${round.round}`),
	);
	return (lab?.rounds ?? [])
		.filter(
			(round) => isTry(round) && under.has(`${round.variant}#${round.round}`),
		)
		.flatMap((round) => round.tries);
}

/** Counts per check over some rounds; with several graders on a check, the one that graded most. An overall grade is the check "passed". */
function countsOf(rounds: ExperimentRound[]): Map<string, Count> {
	const byCheck = Map.groupBy(
		rounds.flatMap((round) => round.grades ?? []),
		(grade) => grade.check ?? "passed",
	);
	return new Map(
		[...byCheck].map(([check, grades]): [string, Count] => {
			const graders = [
				...Map.groupBy(grades, (grade) => grade.by).values(),
			].map(
				(held): Count => [
					held.reduce((sum, grade) => sum + grade.pass, 0),
					held.reduce((sum, grade) => sum + grade.graded, 0),
				],
			);
			return [check, graders.sort((a, b) => b[1] - a[1])[0] ?? [0, 0]];
		}),
	);
}

function addCounts(all: Map<string, Count>[]): Map<string, Count> {
	const sum = new Map<string, Count>();
	for (const [check, [pass, graded]] of all.flatMap((counts) => [...counts])) {
		const held = sum.get(check) ?? [0, 0];
		sum.set(check, [held[0] + pass, held[1] + graded]);
	}
	return sum;
}

/** A lab outside any experiment as one with no mandate, verdict or grade: its variants read the same way. */
export function experimentOfLab(lab: LabDetail): ExperimentDetail {
	const { source } = lab;
	return {
		id: lab.address,
		question: lab.name,
		state: "ended",
		spent: lab.spent,
		budget: 0,
		opened: lab.created,
		roundCount: lab.roundCount,
		keptCount: 0,
		runSpend: { spent: 0, runs: 0, unpriced: 0 },
		mandate: {
			question: lab.name,
			good: "",
			read: [],
			budget: 0,
			involve: { mode: "at-end" },
			peers: [],
		},
		pause: { paused: false },
		calls: [
			{
				lab: lab.name,
				...(source.from === "call"
					? {
							call: source.address,
							graphId: source.graphId,
							node: source.node,
							n: source.n,
						}
					: {}),
				rounds: lab.rounds.map(
					(round): ExperimentRound => ({
						lab: lab.name,
						variant: round.variant,
						why: lab.variants.find((each) => each.name === round.variant)?.why,
						...(round.variant === lab.name ? { baseline: true } : {}),
						round: round.round,
						kind: round.kind,
						at: round.at,
						tryCount: round.tries.length,
						cost: round.cost,
						dot: round.variant === lab.name ? "baseline" : "open",
						peers: [],
						disagreement: false,
					}),
				),
			},
		],
		verdicts: [],
		events: [],
		personWords: [],
	};
}

export interface ExperimentRows {
	/** What waits for the person, then what was kept, then newest first. */
	ideas: IdeaRow[];
	original?: IdeaRow;
	checks: string[];
	tryCount: number;
	lost: number;
	firstAt?: string;
	lastAt?: string;
}

const RANK: Record<string, number> = {
	"your call": 0,
	"to confirm": 1,
	kept: 2,
};
const rankOf = (row: IdeaRow) => RANK[row.idea?.standing ?? ""] ?? 3;

/** The variants sent with no reason written: their edit is what names them. */
export const variantsWithoutReason = (
	experiment: ExperimentDetail,
): VariantRef[] => {
	const seen = new Map<string, VariantRef>();
	for (const round of experiment.calls.flatMap((call) => call.rounds))
		if (!round.baseline && !round.why && isTry(round))
			seen.set(round.variant, { lab: round.lab, variant: round.variant });
	return [...seen.values()];
};

/** Rows with no reason and no verdict that made the same edit, as one row over their calls. */
function joinedBySameEdit(
	rows: IdeaRow[],
	changes: Map<string, VariantChange>,
): IdeaRow[] {
	const groups = Map.groupBy(rows, (row) => {
		const change = changes.get(row.key);
		return row.idea?.why || row.idea?.standing || !change
			? `row:${row.key}`
			: change.key;
	});
	return [...groups.values()].map((held) => {
		const [first] = held as [IdeaRow];
		const change = first.idea?.why ? undefined : changes.get(first.key);
		const title = change?.firstLine
			? `${change.firstLine}${change.moreLines ? ` (+${change.moreLines})` : ""}`
			: first.title;
		const lanes = held.flatMap((row) => row.lanes);
		return {
			...first,
			title,
			variants: held.flatMap((row) => row.variants),
			lanes,
			tries: held.flatMap((row) => row.tries),
			original: held.flatMap((row) => row.original),
			counts: addCounts(held.map((row) => row.counts)),
			originalCounts: addCounts(held.map((row) => row.originalCounts)),
			tryCount: held.reduce((sum, row) => sum + row.tryCount, 0),
			cost: held.reduce((sum, row) => sum + row.cost, 0),
			at: held.reduce((at, row) => (row.at > at ? row.at : at), ""),
		};
	});
}

export function experimentRowsOf(
	experiment: ExperimentDetail,
	labs: Map<string, LabDetail>,
	changes: Map<string, VariantChange>,
): ExperimentRows {
	const callOf = new Map(experiment.calls.map((call) => [call.lab, call]));
	const originalRounds = new Map(
		experiment.calls.map((call) => [
			call.lab,
			call.rounds.filter((round) => round.baseline),
		]),
	);
	const laneOf = (
		lab: string,
		variant: string,
		rounds: ExperimentRound[],
	): CallLane => {
		const call = callOf.get(lab);
		const original = originalRounds.get(lab) ?? [];
		const match = rounds.find(
			(round) => round.match?.verdict === "differs",
		)?.match;
		return {
			lab,
			variant,
			address: call?.call,
			name: call?.n ? `${call.node} ${String(call.n).padStart(4, "0")}` : lab,
			own: triesOf(labs.get(lab), rounds),
			original: triesOf(labs.get(lab), original),
			asks: (labs.get(lab)?.rounds ?? [])
				.filter((round) => round.kind === "ask" && round.variant === variant)
				.flatMap((round) => round.tries),
			reads: readPathsOf(labs.get(lab)?.reads ?? [], variant),
			...(match?.verdict === "differs" ? { differsBy: match.byTokens } : {}),
			counts: countsOf(rounds),
			originalCounts: countsOf(original),
		};
	};
	const rowOf = (
		key: string,
		lanes: CallLane[],
		rounds: ExperimentRound[],
		idea?: ExperimentIdea,
	): IdeaRow => ({
		key,
		title: idea ? ideaTitleOf(idea) : "Original prompt",
		variants: lanes.map((lane) => lane.variant),
		idea,
		lanes,
		tries: lanes.flatMap((lane) => lane.own),
		original: lanes.flatMap((lane) => lane.original),
		counts: addCounts(lanes.map((lane) => lane.counts)),
		originalCounts: addCounts(lanes.map((lane) => lane.originalCounts)),
		tryCount: rounds
			.filter(isTry)
			.reduce((sum, round) => sum + round.tryCount, 0),
		cost: rounds.reduce((sum, round) => sum + (round.cost ?? 0), 0),
		at: rounds.reduce((at, round) => (round.at > at ? round.at : at), ""),
	});
	const apart = ideasOf(experiment)
		.filter((idea) => !isBaselineIdea(idea))
		.map((idea) =>
			rowOf(
				idea.cases[0]?.variant ?? "",
				idea.cases
					.map((each) => laneOf(each.lab, each.variant, each.rounds))
					.sort((a, b) => a.name.localeCompare(b.name)),
				idea.cases.flatMap((each) => each.rounds),
				idea,
			),
		);
	const ideas = joinedBySameEdit(apart, changes).sort(
		(a, b) => rankOf(a) - rankOf(b) || (a.at < b.at ? 1 : -1),
	);
	const sentAsIs = experiment.calls.filter(
		(call) => (originalRounds.get(call.lab)?.length ?? 0) > 0,
	);
	const original = sentAsIs.length
		? rowOf(
				sentAsIs[0]?.lab ?? "",
				sentAsIs.map((call) =>
					laneOf(call.lab, call.lab, originalRounds.get(call.lab) ?? []),
				),
				sentAsIs.flatMap((call) => originalRounds.get(call.lab) ?? []),
			)
		: undefined;
	const rows = [...ideas, ...(original ? [original] : [])];
	const named = experiment.mandate.checks?.map((check) => check.name) ?? [];
	const graded = new Set(rows.flatMap((row) => [...row.counts.keys()]));
	const rounds = experiment.calls.flatMap((call) => call.rounds);
	const times = rounds.map((round) => round.at).sort();
	return {
		ideas,
		original,
		checks: [
			...named.filter((check) => graded.has(check)),
			...[...graded].filter((check) => !named.includes(check)),
		],
		tryCount: rows.reduce((sum, row) => sum + row.tryCount, 0),
		lost: rows
			.flatMap((row) => row.tries)
			.filter((each) => each.status === "failed").length,
		firstAt: times[0],
		lastAt: times.at(-1),
	};
}

// ── order ────────────────────────────────────────────────────────────────

/** What orders the rows: their standing and time, or a column. */
export type SortBy =
	| "standing"
	| "length"
	| "tries"
	| "cost"
	| `check:${string}`;

/** Which replies an idea opens on. */
export type RepliesFirst =
	| { kind: "newest" }
	| { kind: "check"; check: string }
	| { kind: "lost" };

const shareOf = (count: Count | undefined) =>
	count?.[1] ? count[0] / count[1] : undefined;

/** By a check: the idea's share less the original's on the same calls, the largest first; by length, the shortest first. What has nothing to be ordered by goes last. */
export function sortedBy(rows: IdeaRow[], by: SortBy): IdeaRow[] {
	if (by === "standing") return rows;
	const sortValue = (row: IdeaRow): number | undefined => {
		if (by === "tries") return row.tryCount;
		if (by === "cost") return row.cost;
		if (by === "length") {
			const ratio = medianOf(lengthsAgainstOriginal(row.lanes));
			return ratio === undefined ? undefined : -ratio;
		}
		const check = by.slice("check:".length);
		const own = shareOf(row.counts.get(check));
		const from = shareOf(row.originalCounts.get(check));
		return own === undefined || from === undefined ? undefined : own - from;
	};
	return rows
		.map((row) => ({ row, value: sortValue(row) ?? Number.NEGATIVE_INFINITY }))
		.sort((a, b) => (a.value === b.value ? 0 : b.value - a.value))
		.map(({ row }) => row);
}

// ── replies ──────────────────────────────────────────────────────────────

/** A reply this short is an answer, not a text: its words are counted, its length says nothing. */
const ONE_WORD_TOKENS = 5;

export const tokensOutOf = (tries: LabTry[]): number[] =>
	tries.flatMap((each) => (each.usage ? [each.usage.output] : []));

export function medianOf(values: number[]): number | undefined {
	if (values.length === 0) return undefined;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2
		? sorted[middle]
		: ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

export const areOneWord = (tries: LabTry[]): boolean => {
	const replies = tries.flatMap((each) =>
		each.status === "answered" && each.reply ? [each.reply.trim()] : [],
	);
	return (
		replies.length > 0 &&
		Math.max(...tokensOutOf(tries)) <= ONE_WORD_TOKENS &&
		replies.every((reply) => !/\s/.test(reply))
	);
};

/** Each answer and how often it came, most often first. */
export const tallyOf = (tries: LabTry[]): [string, number][] =>
	[
		...Map.groupBy(
			tries.flatMap((each) => (each.reply ? [each.reply.trim()] : [])),
			(reply) => reply,
		),
	]
		.map(([reply, held]): [string, number] => [reply, held.length])
		.sort((a, b) => b[1] - a[1]);

/** Each try's length against the original prompt's median on the same call: 1 is as long. */
export const lengthsAgainstOriginal = (lanes: CallLane[]): number[] =>
	lanes.flatMap((lane) => {
		const median = medianOf(tokensOutOf(lane.original));
		return median ? tokensOutOf(lane.own).map((tokens) => tokens / median) : [];
	});
