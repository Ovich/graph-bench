import { expect, test } from "bun:test";
import type { ExperimentComparisons } from "@graph-bench/contracts";
import { baselineLine } from "./overview-lines";

// a keep rests on one comparison and is confirmed by a later one: each named for what it did
const heldWith = (confirmation: object) =>
	({
		reference: { version: "k97", by: "keep" },
		versions: [{ key: "k97", number: 97, name: "rule 2" }],
		decisions: [
			{
				version: "k97",
				kind: "keep",
				humanWords: "ok",
				comparison: 15,
				confirmation,
			},
		],
	}) as unknown as ExperimentComparisons;

test("the baseline names the comparison it was kept on, and the one that confirmed it", () => {
	expect(
		baselineLine(
			heldWith({
				state: "confirmed",
				against: "k86",
				by: [{ n: 16, found: "better" }],
			}),
		),
	).toBe(
		'baseline v97 "rule 2" · kept human (compare:15), confirmed (compare:16)',
	);
});

test("while it waits, only the comparison it was kept on", () => {
	expect(
		baselineLine(heldWith({ state: "waiting", against: "k86", by: [] })),
	).toBe('baseline v97 "rule 2" · kept human (compare:15), unconfirmed');
});
