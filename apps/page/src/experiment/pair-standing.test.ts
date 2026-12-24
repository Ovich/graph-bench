// How far a pair is until it is answered: each says its own, from the replays the bench names as not finished.
import { expect, test } from "bun:test";
import type { NowDoing, PairRow } from "@graph-bench/contracts";
import { pairStandingsOf } from "./pair-standing";

const pairOf = (id: string, name: string, more: Partial<PairRow> = {}) => ({
	id,
	case: name,
	readings: [
		{ reading: "tone", grader: "pairwise" as const, pending: true as const },
	],
	...more,
});
const toReplay = { toReplay: true as const };
const nowOf = (
	what: NowDoing["what"],
	...replays: NonNullable<NowDoing["replays"]>
): NowDoing => ({ what, on: "v1", since: "", replays });

test("a wave at work: what is in, what is being replayed, what is next in it; a case out of it is not replayed yet", () => {
	const rows = [
		pairOf("p1", "r1"),
		pairOf("p2", "r1", toReplay),
		pairOf("p3", "r1", toReplay),
		pairOf("p4", "r2", toReplay),
		pairOf("p5", "r3", toReplay),
		pairOf("p6", "r3", { onLaterRubric: true, readings: [] }),
	];
	const standings = pairStandingsOf(rows, {
		a: "original",
		b: "v1",
		inRound: ["r1", "r2"],
		now: nowOf(
			"replaying",
			{ on: "v1", case: "r1", replay: 2, is: "running" },
			{ on: "v1", case: "r1", replay: 3, is: "next" },
			// the original's, beside it
			{ on: "original", case: "r2", replay: 1, is: "running" },
		),
	});
	expect([...standings.values()]).toEqual([
		"in, not judged",
		"replaying",
		"next in this wave",
		"replaying",
		"not replayed yet",
		"judged on the later rubric",
	]);
});

test("in and to judge: with the judges while one asks, else waiting for a judge; another version's are not its own", () => {
	const rows = [pairOf("p1", "r1"), pairOf("p2", "r2")];
	const at = (now?: NowDoing) => [
		...pairStandingsOf(rows, { a: "original", b: "v1", now }).values(),
	];
	const toJudge = { case: "r1", replay: 1, is: "to judge" as const };
	expect(at(nowOf("judging", { on: "v1", ...toJudge }))).toEqual([
		"with the judges",
		"in, not judged",
	]);
	expect(at(nowOf("waiting for a judge", { on: "v1", ...toJudge }))).toEqual([
		"waiting for a judge",
		"in, not judged",
	]);
	expect(at(nowOf("judging", { on: "original", ...toJudge }))[0]).toBe(
		"in, not judged",
	);
	expect(at()).toEqual(["in, not judged", "in, not judged"]);
});

test("the original's own, two replays a row: either of them says where it is, and none of it is of a wave", () => {
	const rows = [
		pairOf("p1", "r1", { replays: [1, 2], ...toReplay }),
		pairOf("p2", "r1", { replays: [3], ...toReplay }),
	];
	const standings = pairStandingsOf(rows, {
		a: "original",
		b: "original",
		inRound: ["r1"],
		now: nowOf("replaying", {
			on: "original",
			case: "r1",
			replay: 2,
			is: "running",
		}),
	});
	expect([...standings.values()]).toEqual(["replaying", "not replayed yet"]);
	const [first] = rows;
	const saidOf = (
		oneOfTwo: NonNullable<PairRow["oneOfTwo"]>,
		what: NowDoing["what"],
	) => [
		...pairStandingsOf(first ? [{ ...first, oneOfTwo }] : [], {
			a: "original",
			b: "original",
			now: nowOf(what, {
				on: "original",
				case: "r1",
				replay: 2,
				is: what === "judging" ? "to judge" : "running",
			}),
		}).values(),
	];
	// one ahead of the other: counted, whatever the other does
	expect(saidOf("in", "replaying")).toEqual(["1 of 2 in"]);
	expect(saidOf("judged", "judging")).toEqual(["1 of 2 judged"]);
});
