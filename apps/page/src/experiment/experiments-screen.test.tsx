// The open experiment's comparison is read after the overview, never beside it: after a purge the overview's answer
// closes it before it asks for a comparison the purge removed (a 404 in the console, sv1 #39138).
import { expect, test } from "bun:test";
import { overviewAnswerOf } from "./experiments-screen";

test("the open experiment reads again at each answer of the overview, never at the live seq alone", () => {
	const first = { experiments: [{ n: 1 }] };
	let counted = overviewAnswerOf(undefined, first);
	expect(counted.at).toBe(1);
	// a live seq comes: the overview is read again, its answer not in yet, so the same value; nothing read
	counted = overviewAnswerOf(counted, first);
	expect(counted.at).toBe(1);
	// its answer: the experiment page, if the experiment is still held, reads at it
	counted = overviewAnswerOf(counted, { experiments: [{ n: 1 }] });
	expect(counted.at).toBe(2);
});
