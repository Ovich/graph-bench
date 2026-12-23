// Which conversations an experiment works on, and which it holds back to confirm a result on: a third, at least as many as
// a confirmation takes. A conversation never changes side, in any experiment: what was worked on is no test, and what was
// held back stays unseen.
import { createHash } from "node:crypto";
import { CONFIDENCE, leastCasesAt } from "@graph-bench/contracts";
import { Cases } from "../cases";
import type { CaseRecord, Records } from "../records";

/** The fewest conversations any result can be read on. */
export const CONVERSATIONS_LEAST = leastCasesAt(CONFIDENCE);

export interface Split {
	/** Case names, by side; none held back under twice the fewest. */
	tuning: string[];
	test?: string[];
	/** How many conversations each side holds. */
	workedOn: number;
	heldBack: number;
	/** Held back by an earlier experiment, too few now to confirm on: left out. */
	leftOut: number;
	/** Every conversation there is, those on no side before this one, those an earlier experiment holds back, and which did. */
	conversations: number;
	free: number;
	heldBefore: number;
	heldBy: number[];
}

type Side = "tuning" | "test";

/** The side each case already has, by name, and the experiment that gave it: worked on once, it is worked on. */
function sidesTaken(records: Records) {
	const sides = new Map<string, { side: Side; by: number }>();
	for (const { n, setup } of records.experiments.list())
		for (const side of ["test", "tuning"] as const)
			for (const name of setup.cases[side] ?? [])
				if (side === "tuning" || !sides.has(name))
					sides.set(name, { side, by: n });
	return sides;
}

/** How many of so many conversations a split holds back: a third, at least a confirmation's; none under twice the fewest. */
const heldBackWanted = (conversations: number): number =>
	conversations >= 2 * CONVERSATIONS_LEAST
		? Math.max(CONVERSATIONS_LEAST, Math.round(conversations / 3))
		: 0;

/**
 * The sides once `more` new conversations are recorded, each on no side yet: those held back before stay, new ones are
 * drawn up to the third, and none is held back while too few could confirm.
 */
export function splitAfterRecording(
	{ conversations, free, heldBefore }: Split,
	more: number,
): Pick<Split, "workedOn" | "heldBack"> {
	const total = conversations + more;
	const drawn = Math.min(
		free + more,
		Math.max(0, heldBackWanted(total) - heldBefore),
	);
	const canConfirm = heldBefore + drawn >= CONVERSATIONS_LEAST;
	const held = canConfirm ? heldBefore + drawn : heldBefore;
	return { workedOn: total - held, heldBack: canConfirm ? held : 0 };
}

const lotOf = (key: string) => createHash("sha256").update(key).digest("hex");

/** `balance`: the tag the mix was balanced on; those worked on come in the one order every version takes them in. */
export function splitOf(
	records: Records,
	cases: readonly CaseRecord[],
	balance?: string,
): Split {
	const taken = sidesTaken(records);
	const names = new Set(cases.map(({ name }) => name));
	// an earlier case may join two conversations by the input they share
	const earlier = [...taken.keys()]
		.filter((name) => !names.has(name))
		.flatMap((name) => records.cases.get(name) ?? []);
	const keys = Cases.threadsOf([...cases, ...earlier]);
	const sideOf = new Map<string, { side: Side; by: number }>();
	for (const [name, held] of taken) {
		const key = keys.get(name);
		if (key && (held.side === "tuning" || !sideOf.has(key)))
			sideOf.set(key, held);
	}
	const conversations = Map.groupBy(
		cases,
		({ name }) => keys.get(name) ?? name,
	);
	const of = (side: Side) =>
		[...conversations.keys()].filter((key) => sideOf.get(key)?.side === side);
	const wanted = heldBackWanted(conversations.size);
	const free = [...conversations.keys()]
		.filter((key) => !sideOf.has(key))
		.sort((one, other) => lotOf(one).localeCompare(lotOf(other)));
	const before = of("test");
	const drawn = free.slice(0, Math.max(0, wanted - before.length));
	const canConfirm = before.length + drawn.length >= CONVERSATIONS_LEAST;
	const test = new Set(canConfirm ? [...before, ...drawn] : before);
	const on = (isIn: (key: string) => boolean) =>
		[...conversations]
			.filter(([key]) => isIn(key))
			.flatMap(([, held]) => held.map(({ name }) => name));
	return {
		tuning: Cases.inFairOrder(
			records,
			cases.filter(({ name }) => !test.has(keys.get(name) ?? name)),
			balance,
		).map(({ name }) => name),
		...(canConfirm ? { test: on((key) => test.has(key)) } : {}),
		workedOn: conversations.size - test.size,
		heldBack: canConfirm ? test.size : 0,
		leftOut: canConfirm ? 0 : test.size,
		conversations: conversations.size,
		free: free.length,
		heldBefore: before.length,
		heldBy: [
			...new Set(before.flatMap((key) => sideOf.get(key)?.by ?? [])),
		].sort((one, other) => one - other),
	};
}
