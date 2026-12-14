import { expect, test } from "bun:test";
import type {
	Comparison,
	ExperimentComparisons,
	ExperimentVersion,
	VersionDecision,
} from "@graph-bench/contracts";
import {
	answersJudgedOf,
	isKeptUncertain,
	judgedByOf,
	rowsOf,
	signedOf,
	waitingOf,
	withNoOtherJudge,
} from "./comparisons-reading";

const version = (
	key: string,
	more: Partial<ExperimentVersion> = {},
): ExperimentVersion => ({
	key,
	name: key,
	variant: key,
	changes: [],
	at: "2026-12-14T08:00:00.000Z",
	cases: 21,
	answers: 63,
	answersJudged: 63,
	checks: [],
	opinions: [],
	...more,
});
const comparison = (n: number, more: Partial<Comparison> = {}): Comparison => ({
	n,
	at: `2026-12-14T${10 + n}:00:00.000Z`,
	a: "shorter",
	b: "original",
	kind: "full",
	rubric: 1,
	judges: { count: 3, of: 3 },
	failed: { a: 0, b: 0 },
	messagesLeftOut: 0,
	numbers: {
		verdict: "not certain",
		share: { value: 0.55, low: 0.4, high: 0.7 },
		cases: 21,
		uneven: 18,
		pairs: { won: 33, lost: 26, tied: 4, noPick: 0 },
		criteria: [],
		words: { a: 50, b: 60 },
	},
	...more,
});
const decision = (more: Partial<VersionDecision>): VersionDecision => ({
	version: "shorter",
	variant: "shorter",
	kind: "go on",
	words: "why",
	basis: { on: "comparison", n: 1 },
	at: "2026-12-14T12:00:00.000Z",
	...more,
});
const held = (
	more: Partial<ExperimentComparisons> = {},
): ExperimentComparisons => ({
	reference: { version: "original", by: "start" },
	versions: [version("original"), version("shorter")],
	comparisons: [],
	decisions: [],
	rubrics: [],
	...more,
});

test("a comparison's line holds the newest decision that stands on it; one that stands on none has its own line", () => {
	const rows = rowsOf(
		held({
			comparisons: [comparison(2), comparison(1)],
			decisions: [
				decision({ comparison: 1, words: "first" }),
				decision({ comparison: 1, words: "then" }),
				decision({ words: "alone", at: "2026-12-14T11:30:00.000Z" }),
			],
		}),
	);
	expect(rows.map((row) => [row.comparison?.n, row.decision?.words])).toEqual([
		[2, undefined],
		[undefined, "alone"],
		[1, "then"],
	]);
});

test("a decision that waits does so until a later one on the same version", () => {
	const waits = decision({ kind: "keep", waits: true });
	expect(waitingOf(held({ decisions: [waits] }))).toEqual([waits]);
	expect(
		waitingOf(held({ decisions: [waits, decision({ kind: "drop" })] })),
	).toEqual([]);
});

test("a keep on a comparison that was not certain is said so; one that still waits is no keep", () => {
	const all = held({ comparisons: [comparison(1)] });
	expect(isKeptUncertain(all, decision({ kind: "keep" }))).toBe(true);
	expect(isKeptUncertain(all, decision({ kind: "keep", waits: true }))).toBe(
		false,
	);
	expect(
		isKeptUncertain(
			all,
			decision({
				kind: "keep",
				basis: { on: "script", check: "dates", count: 61, of: 63 },
			}),
		),
	).toBe(false);
});

test("who judged a version: its judges, a judge at work, nobody yet; before the rule, only what is on record", () => {
	const judged = version("shorter", { judged: { on: "comparison", n: 1 } });
	const all = held({ comparisons: [comparison(1)] });
	expect(judgedByOf(all, judged)).toBe("3 judges, blind");
	expect(judgedByOf(all, version("other"))).toBe("not judged yet");
	expect(
		judgedByOf(
			held({
				comparisons: [
					comparison(1, { numbers: undefined, judges: { count: 1, of: 3 } }),
				],
			}),
			version("shorter"),
		),
	).toBe("1 of 3 judges");
	const old = held({
		decisions: [
			decision({
				basis: {
					on: "recorded",
					judged: "marked by j, not through a blind file",
				},
			}),
		],
	});
	expect(judgedByOf(old, version("shorter"))).toBe(
		"marked by j, not through a blind file",
	);
	expect(withNoOtherJudge(old)).toBe(1);
});

test("how many answers a judge has read is said while it is some and not all", () => {
	expect(
		[0, 21, 63].map((answersJudged) =>
			answersJudgedOf(version("shorter", { answersJudged })),
		),
	).toEqual([undefined, "21 of 63 answers judged", undefined]);
});

test("grade points carry their sign, and none when there is nothing", () => {
	expect([0.84, -0.4, 0.04, -0.04].map(signedOf)).toEqual([
		"+0.8",
		"−0.4",
		"0.0",
		"0.0",
	]);
});
