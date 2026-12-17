// The pairs of a comparison (the compare spec §3): which answers stand against which, on which cases, what both answer, and
// which side a judge sees first. Nothing here is judged, and nothing is written.
import { randomInt } from "node:crypto";
import type { CaseFacts, Comparison, Side } from "@graph-bench/contracts";
import type { HeldVersion as Version } from "../experiment";
import { Lab, type LabReadContext } from "../lab";
import type { PairRecord, PairSide, TryRecord } from "../records";

/** A try's address, `v:<variant>/t:<n>`. */
export const addressOf = (side: Pick<PairSide, "variant" | "n">): string =>
	`v:${side.variant}/t:${side.n}`;

export interface Drawing {
	a: Version;
	b: Version;
	/** A self-check, a version against itself: its own answers, each pair in both orders. */
	isSelfCheck: boolean;
	/** Pairs a case, at most. */
	most: number;
	/** By address, the reply as its reader sees it (`--replies`). */
	texts?: ReadonlyMap<string, string>;
	/** By address, why `--replies` leaves one out, its pair with it. */
	leftOut?: ReadonlyMap<string, string>;
	/** Answers to leave out, and those to take only when there are no others, by address. */
	out: ReadonlySet<string>;
	last: ReadonlySet<string>;
}

export interface Drawn {
	/** In both orders for `isSelfCheck`; the side shown first and the file are drawn after. */
	pairs: Omit<PairRecord, "blindId" | "first" | "file">[];
	/** By address, the replies that `--replies` has no line for. */
	untold: string[];
	facts: Record<string, CaseFacts>;
	messagesLeftOut: number;
	failed: Record<Side, number>;
	isShort: boolean;
	leftOut: NonNullable<Comparison["leftOut"]>;
	/** The shared cases a pair was drawn on, before `--replies` left any out. */
	cases: string[];
}

const FAILED_MOST = 0.1;

/** A version's tries on a case, oldest first. */
const triesOn = (
	context: LabReadContext,
	version: Version,
	of: string,
): TryRecord[] => {
	const variant = version.cases.get(of);
	return variant
		? context.records.tries
				.ofVariant(variant.name)
				.filter((each) => each.kind === "try")
		: [];
};

/** The cases both have an answer on that none of `read` holds. */
export const casesUnread = (
	context: LabReadContext,
	a: Version,
	b: Version,
	read: ReadonlySet<string>,
): string[] =>
	commonCases(a, b).filter((of) =>
		[a, b].every((version) =>
			triesOn(context, version, of).some(
				(each) => each.status === "answered" && !read.has(addressOf(each)),
			),
		),
	);

/** The cases both were sent on. */
export const commonCases = (a: Version, b: Version): string[] =>
	[...a.cases.keys()].filter((of) => b.cases.has(of)).sort();

export function drawnPairs(context: LabReadContext, drawing: Drawing): Drawn {
	const { a, b, isSelfCheck, texts } = drawing;
	const drawn: Drawn = {
		pairs: [],
		untold: [],
		facts: {},
		messagesLeftOut: 0,
		failed: { a: 0, b: 0 },
		isShort: false,
		leftOut: { a: 0, b: 0, why: [] },
		cases: [],
	};
	const sent = { a: 0, b: 0 };
	for (const of of commonCases(a, b)) {
		const answersOf = (version: Version, side: Side): PairSide[] => {
			const tries = triesOn(context, version, of);
			// an outage counts once: what was sent since the last answer that a comparison read
			const since = tries.slice(
				tries.findLastIndex((each) => drawing.last.has(addressOf(each))) + 1,
			);
			sent[side] += since.length;
			drawn.failed[side] += since.filter(
				(each) => each.status === "failed",
			).length;
			const held = tries
				.filter((each) => each.status === "answered")
				.map((each) => ({
					variant: each.variant,
					n: each.n,
					text: texts?.get(addressOf(each)) ?? Lab.replyText(each),
				}))
				.filter((each) => !drawing.out.has(addressOf(each)));
			const isLast = (each: PairSide) => drawing.last.has(addressOf(each));
			return [...held.filter((each) => !isLast(each)), ...held.filter(isLast)];
		};
		const one = answersOf(a, "a");
		const other = isSelfCheck ? [] : answersOf(b, "b");
		const matched = isSelfCheck
			? one.flatMap((each, at) => {
					const next = one[at + 1];
					return at % 2 === 0 && next ? [[each, next] as const] : [];
				})
			: one.flatMap((each, at) => {
					const facing = other[at];
					return facing ? [[each, facing] as const] : [];
				});
		for (const [left, right] of matched.slice(0, drawing.most)) {
			if (texts)
				drawn.untold.push(
					...[left, right].map(addressOf).filter((each) => !texts.has(each)),
				);
			const pair = { case: of, a: left, b: right };
			for (const _order of isSelfCheck ? [1, 2] : [1])
				drawn.pairs.push({ ...pair, n: drawn.pairs.length + 1 });
		}
		if (matched.length === 0) continue;
		drawn.cases.push(of);
		const { facts, leftOut } = factsOf(context, a, b, of);
		drawn.facts[of] = facts;
		drawn.messagesLeftOut += leftOut;
	}
	drawn.isShort = (["a", "b"] as const).some(
		(side) => drawn.failed[side] > FAILED_MOST * sent[side],
	);
	const { pairs, leftOut } = drawn;
	const whyOf = (side: PairSide) => drawing.leftOut?.get(addressOf(side));
	for (const side of ["a", "b"] as const) {
		const whys = pairs.flatMap((pair) => whyOf(pair[side]) ?? []);
		leftOut[side] = whys.length;
		leftOut.why = [...new Set([...leftOut.why, ...whys])];
		if (whys.length > FAILED_MOST * pairs.length) leftOut.tooMany = true;
	}
	drawn.pairs = pairs.filter(({ a, b }) => !whyOf(a) && !whyOf(b));
	return drawn;
}

/** What needs no judge, on every criterion: two equal replies are a tie, and an empty one loses to a reply. */
export function settledPick({
	a,
	b,
}: Pick<PairRecord, "a" | "b">):
	| { pick: Side | "tie"; why: string }
	| undefined {
	const [one, other] = [a.text.trim(), b.text.trim()];
	if (one === other)
		return { pick: "tie", why: "the two replies are the same: not judged" };
	if (one && other) return undefined;
	return { pick: one ? "a" : "b", why: "the other reply is empty: not judged" };
}

/** The messages both requests hold, in order; never the system prompt, the tools or a message that differs. */
function factsOf(
	context: LabReadContext,
	a: Version,
	b: Version,
	of: string,
): { facts: CaseFacts; leftOut: number } {
	const [ones, others] = [a, b].map((version) =>
		Lab.messages(context, version.cases.get(of)?.name ?? "").map((message) => ({
			message,
			as: JSON.stringify(message),
		})),
	) as [Held[], Held[]];
	const elsewhere = new Set(others.map((each) => each.as));
	const shared = ones.filter((each) => elsewhere.has(each.as));
	return {
		facts: { messages: shared.map((each) => each.message) },
		leftOut: Math.max(ones.length, others.length) - shared.length,
	};
}
interface Held {
	message: CaseFacts["messages"][number];
	as: string;
}

// ── which side first, and in which file ──────────────────────────────────

/** A judge reads about 20 pairs well (the proof); up to this many rather than a last file of a few. */
export const PAIRS_MOST = 24;
/** About 40,000 tokens: two reads of the judge's file. */
export const LETTERS_MOST = 160_000;

export function shuffled<Item>(items: readonly Item[]): Item[] {
	const left = [...items];
	return items.map(() => left.splice(randomInt(left.length), 1)[0] as Item);
}

/** The first pair of every case, then the second, …: a group never holds a case twice, nor a pair in both orders. */
export function groupsOf<Pair extends { case: string }>(
	pairs: readonly Pair[],
): Pair[][] {
	const groups: Pair[][] = [];
	const seen = new Map<string, number>();
	for (const pair of pairs) {
		const at = seen.get(pair.case) ?? 0;
		seen.set(pair.case, at + 1);
		groups[at] = [...(groups[at] ?? []), pair];
	}
	return groups;
}

/**
 * The pairs judges have to read, as files: each shows each side first as often as the other, give or take one, and the odd
 * ones are shared out, so the comparison is even too. A look keeps every file of its pairs too: one judge reads them
 * all, and no case drawn is dropped for being over the letters one file holds.
 */
export function filesOf<
	Pair extends Pick<PairRecord, "n" | "case" | "a" | "b">,
>(
	pairs: readonly Pair[],
	lettersOf: (pair: Pair) => number,
): (Pair & { first: Side })[][] {
	const files = groupsOf(pairs).flatMap((group) => {
		// a case over the limit has its own file, read in parts
		const alone = group.filter((pair) => lettersOf(pair) > LETTERS_MOST);
		const rest = shuffled(group.filter((pair) => !alone.includes(pair)));
		const letters = rest.reduce((sum, pair) => sum + lettersOf(pair), 0);
		const count = Math.max(
			Math.ceil(rest.length / PAIRS_MOST),
			Math.ceil(letters / LETTERS_MOST),
		);
		return [
			...Array.from({ length: count }, (_, file) =>
				rest.filter((_pair, at) => at % count === file),
			),
			...alone.map((pair) => [pair]),
		];
	});
	const shown = new Map<string, Side>();
	let odd: Side = randomInt(2) ? "a" : "b";
	return files.map((file) => {
		const start = odd;
		if (file.length % 2) odd = otherOf(odd);
		const sides = shuffled(
			file.map((_, at) => (at % 2 ? otherOf(start) : start)),
		);
		return file.map((pair, at) => {
			// the second order of a pair shows first the side the other did not
			const answers = `${addressOf(pair.a)} ${addressOf(pair.b)}`;
			const before = shown.get(answers);
			const first = before ? otherOf(before) : (sides[at] as Side);
			shown.set(answers, first);
			return { ...pair, first };
		});
	});
}
export const otherOf = (side: Side): Side => (side === "a" ? "b" : "a");
