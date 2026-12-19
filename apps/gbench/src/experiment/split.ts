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
}

type Side = "tuning" | "test";

/** The side each case already has, by name: worked on once, it is worked on. */
function sidesTaken(records: Records): Map<string, Side> {
	const sides = new Map<string, Side>();
	for (const { setup } of records.experiments.list())
		for (const side of ["test", "tuning"] as const)
			for (const { name } of Cases.inSet(records, setup.cases?.[side]))
				if (side === "tuning" || !sides.has(name)) sides.set(name, side);
	return sides;
}

const lotOf = (key: string) => createHash("sha256").update(key).digest("hex");

export function splitOf(records: Records, cases: readonly CaseRecord[]): Split {
	const taken = sidesTaken(records);
	const names = new Set(cases.map(({ name }) => name));
	// an earlier case may join two conversations by the input they share
	const earlier = [...taken.keys()]
		.filter((name) => !names.has(name))
		.flatMap((name) => records.cases.get(name) ?? []);
	const keys = Cases.threadsOf([...cases, ...earlier]);
	const sideOf = new Map<string, Side>();
	for (const [name, side] of taken) {
		const key = keys.get(name);
		if (key && (side === "tuning" || !sideOf.has(key))) sideOf.set(key, side);
	}
	const conversations = Map.groupBy(
		cases,
		({ name }) => keys.get(name) ?? name,
	);
	const of = (side: Side) =>
		[...conversations.keys()].filter((key) => sideOf.get(key) === side);
	const isSplit = conversations.size >= 2 * CONVERSATIONS_LEAST;
	const wanted = isSplit
		? Math.max(CONVERSATIONS_LEAST, Math.round(conversations.size / 3))
		: 0;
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
		tuning: on((key) => !test.has(key)),
		...(canConfirm ? { test: on((key) => test.has(key)) } : {}),
		workedOn: conversations.size - test.size,
		heldBack: canConfirm ? test.size : 0,
		leftOut: canConfirm ? 0 : test.size,
	};
}
