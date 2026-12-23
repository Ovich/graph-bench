// Now (doc 1374): every graph's runs by turn, nested ones under their caller in call order, the newest turn on top.
import { expect, test } from "bun:test";
import type { RunListing } from "@graph-bench/contracts";
import {
	agoWordsOf,
	isLandingOnNow,
	isRunInProgress,
	liveRunsOf,
	nowTurnsOf,
	threadsFollowedOf,
} from "./now-turns";

const runOf = (
	graphId: string,
	name: string,
	startedAt: string,
	more: Partial<RunListing> = {},
): RunListing => ({
	graphId,
	name,
	threadId: "8f2c",
	status: "success",
	startedAt: `2026-12-23T11:${startedAt}.000Z`,
	byBench: false,
	startedBy: "the app",
	calls: 1,
	...more,
});
const nestedIn = (graphId: string, name: string) => ({
	nestedIn: { graphId, name, startedBy: "the app", byBench: false },
});

// the newest first, as the instance lists them
const walk: RunListing[] = [
	runOf("brief_phase", "r172", "45:51", {
		...nestedIn("application", "r235"),
		status: "running",
	}),
	runOf("profile_reading", "r171", "45:10", nestedIn("application", "r235")),
	runOf("application", "r235", "45:02", { status: "running" }),
	runOf("strategy", "r168", "44:31", {
		...nestedIn("application", "r234"),
		threadId: "41ad",
	}),
	runOf("gatherer", "r170", "44:12", {
		...nestedIn("profile_reading", "r169"),
		threadId: "41ad",
	}),
	runOf("profile_reading", "r169", "43:47", {
		...nestedIn("application", "r234"),
		threadId: "41ad",
	}),
	runOf("application", "r234", "43:40", { threadId: "41ad" }),
	runOf("intake", "r88", "42:15", { threadId: "41ad" }),
];

const rowsOf = (turn: ReturnType<typeof nowTurnsOf>[number]) =>
	turn.rows.map(({ run, depth }) => `${depth} ${run.graphId}/${run.name}`);

test("runs group by the root run that called them, the newest turn on top", () => {
	const turns = nowTurnsOf(walk);
	expect(turns.map((turn) => `${turn.root.graphId}/${turn.root.name}`)).toEqual(
		["application/r235", "application/r234", "intake/r88"],
	);
});

test("nested runs sit under their caller, indented, in call order", () => {
	const [, application] = nowTurnsOf(walk);
	expect(application && rowsOf(application)).toEqual([
		"0 application/r234",
		"1 profile_reading/r169",
		"2 gatherer/r170",
		"1 strategy/r168",
	]);
});

test("a turn is live while any of its runs runs; each thread's turns counted from its first", () => {
	const turns = nowTurnsOf(walk);
	expect(turns.map((turn) => [turn.threadId, turn.turn, turn.isLive])).toEqual([
		["8f2c", 1, true],
		["41ad", 2, false],
		["41ad", 1, false],
	]);
});

test("a run whose caller is past the window heads a turn of its own", () => {
	const orphan = runOf(
		"gatherer",
		"r9",
		"40:00",
		nestedIn("application", "r1"),
	);
	expect(nowTurnsOf([orphan]).map(rowsOf)).toEqual([["0 gatherer/r9"]]);
});

test("nothing moves: a run arriving adds its row, every row already shown keeps its order", () => {
	const before = nowTurnsOf(walk.slice(1)).flatMap(rowsOf);
	const after = nowTurnsOf(walk).flatMap(rowsOf);
	expect(after.filter((row) => before.includes(row))).toEqual(before);
});

test("in progress is running or pending; the live runs across every graph", () => {
	expect(isRunInProgress({ status: "pending" })).toBe(true);
	expect(isRunInProgress({ status: "cut" })).toBe(false);
	expect(liveRunsOf(walk).map((run) => run.name)).toEqual(["r172", "r235"]);
});

test("the conversations to follow, the newest first, each once", () => {
	expect(threadsFollowedOf(nowTurnsOf(walk))).toEqual(["8f2c", "41ad"]);
});

test("the open link lands on Now while recording is on and a run started in the last 2 min", () => {
	const at = Date.parse("2026-12-23T11:47:00.000Z");
	expect(isLandingOnNow(walk, true, at)).toBe(true);
	expect(isLandingOnNow(walk, false, at)).toBe(false);
	expect(isLandingOnNow(walk, true, at + 60_000)).toBe(false);
	expect(isLandingOnNow([], true, at)).toBe(false);
});

test("a last run said as the rail says it", () => {
	expect(agoWordsOf(12_400)).toBe("12 s ago");
	expect(agoWordsOf(150_000)).toBe("2 min ago");
	expect(agoWordsOf(3 * 3_600_000 + 5)).toBe("3 h ago");
	expect(agoWordsOf(49 * 3_600_000)).toBe("2 d ago");
	expect(agoWordsOf(-500)).toBe("0 s ago");
});
