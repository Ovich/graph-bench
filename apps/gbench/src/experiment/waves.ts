// The wave plan of sequential testing (seqtest §2.3): only the replays are sequenced. Wave 0, the quick look, replays each
// worked conversation's first case once; waves 1…n replay the rest by whole conversations, wave 1 a third of them (at
// least 3), the rest in at most two even waves. Fixed once at `start` (`setup.waves`), so every round reads the same.
import { Cases } from "../cases";
import type { CaseRecord, ExperimentSetup } from "../records";

/** A worked conversation: its key (`Cases.threadsOf`), its cases oldest first, its first case's balance-key value. */
export interface WaveConversation {
	key: string;
	cases: string[];
	tag?: string;
}

/** The thread keys of waves 1…n; wave 0 is read from them (each one's first case). */
type WavePlan = NonNullable<ExperimentSetup["waves"]>;

/** Wave 1 at least this many conversations, one per tag value where possible. */
const FIRST_WAVE_LEAST = 3;
/** At most this many waves after wave 1. */
const LATER_WAVES_MOST = 2;

/** How many conversations each of waves 1…n takes, of `count`: 7 → 3·2·2, 6 → 3·3, 12 → 4·4·4, 20 → 7·7·6. */
export function waveSizesOf(count: number): number[] {
	if (count <= 0) return [];
	const first = Math.min(
		count,
		Math.max(FIRST_WAVE_LEAST, Math.round(count / 3)),
	);
	const rest = count - first;
	if (rest <= 1) return [count];
	const later = Math.min(LATER_WAVES_MOST, Math.floor(rest / 2));
	return [
		first,
		...Array.from(
			{ length: later },
			(_, at) => Math.floor(rest / later) + (at < rest % later ? 1 : 0),
		),
	];
}

/** Pick order: with a balance key, one conversation of each tag value in turn (values as first seen), else as recorded. */
function inPickOrder(
	conversations: readonly WaveConversation[],
	isBalanced: boolean,
): WaveConversation[] {
	if (!isBalanced) return [...conversations];
	const byTag = [
		...Map.groupBy(conversations, ({ tag }) => tag ?? "").values(),
	];
	const most = Math.max(0, ...byTag.map((held) => held.length));
	return Array.from({ length: most }, (_, turn) =>
		byTag.flatMap((held) => held[turn] ?? []),
	).flat();
}

/** The plan of these worked conversations, given oldest first; never a held-back one. */
export function wavePlanOf(
	conversations: readonly WaveConversation[],
	{ isBalanced }: { isBalanced: boolean },
): WavePlan {
	const keys = inPickOrder(conversations, isBalanced).map(({ key }) => key);
	const sizes = waveSizesOf(keys.length);
	return {
		conversations: sizes.map((size, at) => {
			const from = sizes.slice(0, at).reduce((sum, each) => sum + each, 0);
			return keys.slice(from, from + size);
		}),
	};
}

const casesByKeyOf = (conversations: readonly WaveConversation[]) =>
	new Map(conversations.map(({ key, cases }) => [key, cases]));

/** Wave 0, the quick look: each conversation's first case, in pick order. */
export function wave0CasesOf(
	plan: WavePlan,
	conversations: readonly WaveConversation[],
): string[] {
	const casesOf = casesByKeyOf(conversations);
	return plan.conversations
		.flat()
		.flatMap((key) => casesOf.get(key)?.slice(0, 1) ?? []);
}

/** Replays each wave sends, wave 0 first: one per wave-0 case, then every case filled to `replays`, wave 0's reused. */
export function waveReplaysOf(
	plan: WavePlan,
	conversations: readonly WaveConversation[],
	replays: number,
): number[] {
	const casesOf = casesByKeyOf(conversations);
	const quickLook = wave0CasesOf(plan, conversations).length;
	return [
		quickLook,
		...plan.conversations.map((wave) =>
			wave.reduce(
				(sum, key) => sum + (casesOf.get(key)?.length ?? 0) * replays - 1,
				0,
			),
		),
	];
}

/**
 * The worked conversations of these cases, oldest first, each one's cases oldest first: only those named in `worked`
 * (an experiment's `cases.tuning`), keyed as `Cases.threadsOf` keys them over every case given.
 */
export function workedConversationsOf(
	cases: readonly CaseRecord[],
	worked: readonly string[],
	tagOf: (found: CaseRecord) => string | undefined,
): WaveConversation[] {
	const keys = Cases.threadsOf(cases);
	const isWorked = new Set(worked);
	const oldestFirst = cases
		.filter(({ name }) => isWorked.has(name))
		.toSorted((one, other) => one.startedAt.localeCompare(other.startedAt));
	return [
		...Map.groupBy(oldestFirst, ({ name }) => keys.get(name) ?? name),
	].map(([key, held]) => {
		const tag = held[0] && tagOf(held[0]);
		return {
			key,
			cases: held.map(({ name }) => name),
			...(tag ? { tag } : {}),
		};
	});
}
