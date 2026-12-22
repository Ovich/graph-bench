// What a judge is handed of an item (T143): the id an output is shown under, and the fingerprint of all its judge reads of
// it, by which an experiment's answered hand-outs are taken again.
import { createHash } from "node:crypto";
import type { RubricCriterion } from "@graph-bench/contracts";

/** An output's id in a single grader's file: the same text of one case, under one question, is one reply. */
export const replyIdOf = (reading: string, of: string, text: string): string =>
	`r-${createHash("sha256").update(`${reading}\n${of}\n${text.trim()}`).digest("hex").slice(0, 8)}`;

/**
 * T143: an item's hand-out, hashed: what its judge reads of it (the question, the case, the lines shown in their order)
 * and the round, a self-check's second grading being another judge's by design.
 */
export const handedOutAsOf = (
	{ grader, name, asks, scale }: RubricCriterion,
	caseName: string,
	lines: readonly (readonly [string, string])[],
	isAgain = false,
): string =>
	createHash("sha256")
		.update(
			JSON.stringify([
				grader,
				name,
				asks,
				scale ?? null,
				isAgain,
				caseName,
				lines,
			]),
		)
		.digest("hex")
		.slice(0, 16);
