// The run header's time: "so far" only while the run runs (redesign#D18).
import { expect, test } from "bun:test";
import type { RunDetail } from "@graph-bench/contracts";
import { runTimeWords } from "./run-header";

const runOf = (extra: Partial<RunDetail>): RunDetail =>
	({
		status: "success",
		startedAt: "2026-12-10T10:00:00.000Z",
		...extra,
	}) as RunDetail;

test("an ended run says its time; a long one in minutes", () => {
	expect(runTimeWords(runOf({ endedAt: "2026-12-10T10:00:03.900Z" }))).toBe(
		"3.9 s",
	);
	expect(runTimeWords(runOf({ endedAt: "2026-12-10T10:08:18.000Z" }))).toBe(
		"8 min 18 s",
	);
});

test("a run that ended with no end time recorded has no time, and never counts on", () => {
	expect(runTimeWords(runOf({ status: "error" }))).toBeUndefined();
	expect(runTimeWords(runOf({ status: "success" }))).toBeUndefined();
});

test("a run still running says how long so far", () => {
	expect(runTimeWords(runOf({ status: "running" }))).toMatch(/ s so far$/);
});
