// What the Experiments page draws, derived from what the instance serves: each idea with its tries and, on the same
// recorded calls, the original context's; the counts per check; the original context as a row of its own. All of it from
// the experiment's one answer: no lab is read for a row. Nothing is judged here: shares, medians and counts.
import {
	type ExperimentDetail,
	type ExperimentIdea,
	type ExperimentRound,
	figuresOfTries,
	ideasOf,
	type LabDetail,
	type LabTry,
	originalsOf,
} from "@graph-bench/contracts";
import type { VariantChange } from "./changes";
import { ideaTitleOf } from "./idea-parts";

/** Passed, of how many graded; with several graders on the check, whose marks these are and what the others counted. */
export type Count = [
	pass: number,
	graded: number,
	graders?: { by: string; others: string },
];

/** One recorded call an idea was tried on: its tries, and the original context's on that call. */
export interface CallLane {
	lab: string;
	variant: string;
	/** `<graph>/<run>/<0164>`, absent for a lab written by hand. */
	address?: string;
	name: string;
	own: ExperimentRound[];
	original: ExperimentRound[];
	/** When its newest round started: what the calls are ordered by. */
	at: string;
	/** By how many tokens what was sent differs from the recorded call, when something is missing from it. */
	differsBy?: number;
	/** Both it and the original context have a reply here: with only one there is nothing to compare. */
	compared: boolean;
	counts: Map<string, Count>;
	originalCounts: Map<string, Count>;
	/** The verdict on this call's original, on the original's own row. */
	verdict?: ExperimentIdea;
}

export interface IdeaRow {
	/** Its first variant: what the page's address names. */
	key: string;
	/** The agent's reason; with none, the first line its edit added or removed. */
	title: string;
	variants: string[];
	/** Absent for the original context. */
	idea?: ExperimentIdea;
	/** On the original context's row: the verdict of the original that speaks, a waiting one first. */
	verdict?: ExperimentIdea;
	lanes: CallLane[];
	rounds: ExperimentRound[];
	/** Its tries that got no reply. */
	lost: number;
	/** Of the calls where both have a reply; of all its own when the original context has none on any. */
	counts: Map<string, Count>;
	originalCounts: Map<string, Count>;
	/** Calls its counts leave out: the original context, or the idea, has no reply there. */
	leftOut: number;
	tryCount: number;
	cost: number;
	/** When its newest round started: what the ideas are ordered by, after what waits for the person and what was kept. */
	at: string;
}

const isTry = (round: { kind: string }) => round.kind === "try";

/** Some try of these rounds got its reply. */
export const hasReply = (rounds: ExperimentRound[]): boolean =>
	rounds.some(
		(round) =>
			isTry(round) &&
			round.tryCount > (round.failed ?? 0) + (round.sending ?? 0),
	);

/** The tries of some rounds, whole, from their lab. */
export function triesOf(lab: LabDetail, rounds: ExperimentRound[]): LabTry[] {
	const under = new Set(
		rounds.filter(isTry).map((round) => `${round.variant}#${round.round}`),
	);
	return lab.rounds
		.filter(
			(round) => isTry(round) && under.has(`${round.variant}#${round.round}`),
		)
		.flatMap((round) => round.tries);
}

type Grader = { by: string; pass: number; graded: number };

/** Each check's graders over some rounds, the one that graded most first. An overall grade is the check "passed". */
function gradersOf(rounds: ExperimentRound[]): Map<string, Grader[]> {
	const byCheck = Map.groupBy(
		rounds.flatMap((round) => round.grades ?? []),
		(grade) => grade.check ?? "passed",
	);
	return new Map(
		[...byCheck].map(([check, grades]) => [
			check,
			[...Map.groupBy(grades, (grade) => grade.by)]
				.map(([by, held]) => ({
					by,
					pass: held.reduce((sum, grade) => sum + grade.pass, 0),
					graded: held.reduce((sum, grade) => sum + grade.graded, 0),
				}))
				.sort((a, b) => b.graded - a.graded),
		]),
	);
}

/**
 * Counts per check over some rounds. With several graders on a check the one that graded most, the others in the
 * title; `shownBy` holds the original's counts to the grader the idea's are.
 */
function countsOf(
	rounds: ExperimentRound[],
	shownBy?: Map<string, string>,
): Map<string, Count> {
	const counts = new Map<string, Count>();
	for (const [check, graders] of gradersOf(rounds)) {
		const shown = shownBy
			? graders.find((each) => each.by === shownBy.get(check))
			: graders[0];
		if (!shown) continue;
		const others = graders.filter((each) => each !== shown);
		counts.set(
			check,
			others.length
				? [
						shown.pass,
						shown.graded,
						{
							by: shown.by,
							others: others
								.map((each) => `${each.by} ${each.pass}/${each.graded}`)
								.join(", "),
						},
					]
				: [shown.pass, shown.graded],
		);
	}
	return counts;
}

/** Whose marks each check shows on these rounds. */
const shownByOf = (rounds: ExperimentRound[]): Map<string, string> =>
	new Map(
		[...gradersOf(rounds)].flatMap(([check, graders]) =>
			graders[0] ? [[check, graders[0].by] as [string, string]] : [],
		),
	);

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
		labs: [lab.name],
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
						...figuresOfTries(
							round.kind === "ask"
								? []
								: round.tries.map((each) => ({
										...each,
										output: each.usage?.output,
									})),
						),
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
		humanWords: [],
		reads: lab.reads,
	};
}

export interface ExperimentRows {
	/** What waits for the person, then what was kept, then newest first. */
	ideas: IdeaRow[];
	original?: IdeaRow;
	checks: string[];
	tryCount: number;
	lost: number;
	/** How many recorded calls the experiment was sent on: the header's count. */
	callCount: number;
	firstAt?: string;
	lastAt?: string;
}

/** When the newest of these rounds started: a reply that comes in moves nothing. */
const startedAt = (rounds: ExperimentRound[]): string =>
	rounds.reduce((at, round) => (round.at > at ? round.at : at), "");
const newestFirst = (a: CallLane, b: CallLane): number =>
	b.at.localeCompare(a.at);

/** What a row's address names: the first of its calls, and that call's newest round. */
export const newestRoundOf = (
	row: IdeaRow,
): { variant: string; round: number } => ({
	variant: row.lanes[0]?.variant ?? row.key,
	round: Math.max(1, ...(row.lanes[0]?.own ?? []).map((round) => round.round)),
});

const RANK: Record<string, number> = {
	"the human's call": 0,
	"to confirm": 1,
	kept: 2,
};
const rankOf = (row: IdeaRow) => RANK[row.idea?.standing ?? ""] ?? 3;

/** The original with a verdict that stands for all of them: what waits for the person, then the newest. */
const speakingOriginal = (originals: ExperimentIdea[]) =>
	originals
		.filter((each) => each.standing && each.standing !== "baseline")
		.sort(
			(a, b) => (RANK[a.standing ?? ""] ?? 3) - (RANK[b.standing ?? ""] ?? 3),
		)[0];

export function experimentRowsOf(
	experiment: ExperimentDetail,
	changes: Map<string, VariantChange>,
): ExperimentRows {
	const callOf = new Map(experiment.calls.map((call) => [call.lab, call]));
	const originalRounds = new Map(
		experiment.calls.map((call) => [
			call.lab,
			call.rounds.filter((round) => round.baseline),
		]),
	);
	const originals = originalsOf(experiment);
	const verdictOf = new Map(
		originals.map((each) => [each.cases[0]?.variant, each]),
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
		const compared = hasReply(rounds) && hasReply(original);
		return {
			lab,
			variant,
			address: call?.call,
			name: call?.n ? `${call.node} ${String(call.n).padStart(4, "0")}` : lab,
			own: rounds,
			original,
			at: startedAt(rounds),
			...(match?.verdict === "differs" ? { differsBy: match.byTokens } : {}),
			compared,
			counts: countsOf(rounds),
			originalCounts: countsOf(compared ? original : [], shownByOf(rounds)),
			verdict: verdictOf.get(variant),
		};
	};
	/** One with no reason is named by the first line its edit added or removed. */
	const titleOf = (idea: ExperimentIdea): string => {
		const change = idea.why
			? undefined
			: changes.get(idea.cases[0]?.variant ?? "");
		return change?.firstLine
			? `${change.firstLine}${change.moreLines ? ` (+${change.moreLines})` : ""}`
			: ideaTitleOf(idea);
	};
	const rowOf = (
		key: string,
		lanes: CallLane[],
		rounds: ExperimentRound[],
		idea?: ExperimentIdea,
	): IdeaRow => {
		const compared = lanes.filter((lane) => lane.compared);
		const counted = compared.length
			? compared.flatMap((lane) => lane.own)
			: rounds;
		return {
			key,
			title: idea ? titleOf(idea) : "Original context",
			variants: lanes.map((lane) => lane.variant),
			idea,
			lanes,
			rounds,
			lost: lostOf(rounds),
			counts: countsOf(counted),
			originalCounts: countsOf(
				compared.flatMap((lane) => lane.original),
				shownByOf(counted),
			),
			leftOut: compared.length ? lanes.length - compared.length : 0,
			tryCount: rounds
				.filter(isTry)
				.reduce((sum, round) => sum + round.tryCount, 0),
			cost: rounds.reduce((sum, round) => sum + (round.cost ?? 0), 0),
			at: startedAt(rounds),
		};
	};
	const ideas = ideasOf(experiment)
		.map((idea) =>
			rowOf(
				idea.cases[0]?.variant ?? "",
				idea.cases
					.map((each) => laneOf(each.lab, each.variant, each.rounds))
					.sort(newestFirst),
				idea.cases.flatMap((each) => each.rounds),
				idea,
			),
		)
		.sort((a, b) => rankOf(a) - rankOf(b) || (a.at < b.at ? 1 : -1));
	const sentAsIs = experiment.calls.filter(
		(call) => (originalRounds.get(call.lab)?.length ?? 0) > 0,
	);
	const original = sentAsIs.length
		? {
				...rowOf(
					sentAsIs[0]?.lab ?? "",
					sentAsIs
						.map((call) =>
							laneOf(call.lab, call.lab, originalRounds.get(call.lab) ?? []),
						)
						.sort(newestFirst),
					sentAsIs.flatMap((call) => originalRounds.get(call.lab) ?? []),
				),
				verdict: speakingOriginal(originals),
			}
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
		lost: rows.reduce((sum, row) => sum + row.lost, 0),
		callCount: experiment.calls.length,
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

export const lostOf = (rounds: ExperimentRound[]): number =>
	rounds.reduce((sum, round) => sum + (round.failed ?? 0), 0);

export const tokensOutOf = (rounds: ExperimentRound[]): number[] =>
	rounds.flatMap((round) => round.out ?? []);

export function medianOf(values: number[]): number | undefined {
	if (values.length === 0) return undefined;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2
		? sorted[middle]
		: ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

/** Every reply of these rounds is one word. */
export const areOneWord = (rounds: ExperimentRound[]): boolean =>
	rounds.some((round) => round.words) &&
	rounds.every((round) => round.words || !round.out);

/** Each answer and how often it came, most often first. */
export function tallyOf(rounds: ExperimentRound[]): [string, number][] {
	const counts = new Map<string, number>();
	for (const [word, n] of rounds.flatMap((round) => round.words ?? []))
		counts.set(word, (counts.get(word) ?? 0) + n);
	return [...counts].sort((a, b) => b[1] - a[1]);
}

/** Each try's length against the original context's median on the same call: 1 is as long. */
export const lengthsAgainstOriginal = (lanes: CallLane[]): number[] =>
	lanes.flatMap((lane) => {
		const median = medianOf(tokensOutOf(lane.original));
		return median ? tokensOutOf(lane.own).map((tokens) => tokens / median) : [];
	});
