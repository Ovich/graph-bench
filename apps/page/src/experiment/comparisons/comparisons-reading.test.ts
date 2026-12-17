import { expect, test } from "bun:test";
import type {
	Comparison,
	ExperimentComparisons,
	ExperimentVersion,
	VersionDecision,
} from "@graph-bench/contracts";
import {
	earlierDecisionsOf,
	isKeptUncertain,
	judgedByOf,
	judgedSoFarOf,
	progressOf,
	rowsOf,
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
	cost: 0.04,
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
	casesShared: 21,
	failed: { a: 0, b: 0 },
	messagesLeftOut: 0,
	numbers: {
		evidence: [],
		evidenceLine: "",
		verdict: "not certain",
		found: "not certain",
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
	basis: { on: "comparison", n: 1, against: "original", found: "not certain" },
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
	versionsCompared: 1,
	...more,
});

test("a comparison's line holds the newest decision that stands on it; an old one stands on its version's imported comparison, else it is earlier", () => {
	const imported = { ...comparison(3), kind: "imported" as const, a: "v-old" };
	const all = held({
		comparisons: [imported, comparison(2), comparison(1)],
		decisions: [
			decision({ comparison: 1, words: "first" }),
			decision({ comparison: 1, words: "then" }),
			decision({ version: "v-old", words: "before comparisons" }),
			decision({ version: "v-gone", words: "alone" }),
		],
	});
	expect(
		rowsOf(all).map((row) => [row.comparison?.n, row.decision?.words]),
	).toEqual([
		[3, "before comparisons"],
		[2, undefined],
		[1, "then"],
	]);
	expect(earlierDecisionsOf(all).map((each) => each.words)).toEqual(["alone"]);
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
	const judged = version("shorter", {
		judged: {
			on: "comparison",
			n: 1,
			against: "original",
			found: "not certain",
		},
	});
	const all = held({ comparisons: [comparison(1)] });
	expect(judgedByOf(all, judged)).toBe("3 judges, blind");
	expect(judgedByOf(all, version("other"))).toBe("unjudged");
	const out = held({ comparisons: [comparison(1, { numbers: undefined })] });
	expect(judgedByOf(out, version("shorter"))).toBe("being judged");
	const old = held({
		versions: [version("original"), version("shorter"), version("other")],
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
	// the original is nobody's work to judge
	expect(judgedByOf(old, version("original"))).toBe("");
	expect(withNoOtherJudge(old)).toEqual({ count: 1, of: 2 });
	// marked by another, and nobody decided on it
	const marked = version("other", {
		judged: { on: "recorded", judged: "marked by k" },
	});
	expect(judgedByOf(old, marked)).toBe("marked by k");
	expect(
		withNoOtherJudge({
			...old,
			versions: [...old.versions.slice(0, 2), marked],
		}),
	).toEqual({ count: 0, of: 2 });
});

test("who judged is who read its answers, not what the decision on it rests on", () => {
	const kept = version("shorter", { judged: { on: "human" } });
	const counted = version("shorter", {
		judged: { on: "script", check: "dates", count: 61, of: 63 },
	});
	const look = { kind: "look", judges: { count: 1, of: 1 } } as const;
	const byHuman = {
		judged: { count: 12, of: 12 },
		found: {
			a: 5,
			b: 3,
			ties: 4,
			judgeAgreement: { count: 5, of: 12 },
			at: "2026-12-14T13:00:00.000Z",
		},
	};
	const said = (of: typeof kept, ...comparisons: Comparison[]) =>
		judgedByOf(held({ comparisons }), of);
	expect(said(kept, comparison(1))).toBe("3 judges, blind");
	expect(said(counted, comparison(1))).toBe("3 judges, blind");
	// a look after a whole comparison takes nothing from it
	expect(said(kept, comparison(2, look), comparison(1))).toBe(
		"3 judges, blind",
	);
	expect(said(kept, comparison(2, look))).toBe("1 judge, blind");
	expect(
		said(kept, comparison(2), comparison(1, { calibration: byHuman })),
	).toBe("3 judges, blind, and human");
	// the other side was read as well
	expect(said(version("original"), comparison(1))).toBe("3 judges, blind");
	// a count or a word is no reading
	expect(said(counted)).toBe("unjudged");
	// one that ended is judged by nobody any more
	expect(judgedByOf({ ...held(), isEnded: true }, counted)).toBe(
		"no other judge on record",
	);
	expect(said(kept)).toBe("unjudged");
	expect(said(counted, comparison(1, { numbers: undefined }))).toBe(
		"being judged",
	);
});

test("judges at work are counted, one alone is not; since when is said once ten minutes brought no pick", () => {
	const started = Date.parse("2026-12-14T11:00:00.000Z");
	const said = (minutes: number, more: Partial<Comparison> = {}) =>
		progressOf(
			comparison(1, {
				numbers: undefined,
				judges: { count: 1, of: 3 },
				...more,
			}),
			started + minutes * 60_000,
		);
	const one = { judges: { count: 0, of: 1 } };
	expect(said(9)).toBe("1 of 3 judges done");
	expect(said(11)).toMatch(/^1 of 3 judges done, since .*\d\d:\d\d$/);
	expect(said(11, { lastPickAt: "2026-12-14T11:05:00.000Z" })).toBe(
		"1 of 3 judges done",
	);
	expect(said(9, one)).toBe("");
	expect(said(11, one)).toMatch(/^since /);
});

test("how many answers a judge has read is said while it is some and not all", () => {
	expect(
		[0, 21, 63].map((answersJudged) =>
			judgedSoFarOf(held(), version("shorter", { answersJudged })),
		),
	).toEqual([undefined, "21 of 63 samples judged", undefined]);
});
