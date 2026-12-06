import { expect, test } from "bun:test";
import type { RunTask } from "@graph-bench/contracts";
import { timelineOpeningOf } from "./timeline-opening";

const task = (node: string, step: number, namespace = ""): RunTask => ({
	namespace,
	node,
	taskId: `${namespace}${node}${step}`,
	step,
	startedAt: "2026-12-06T12:00:00Z",
});

test("collapsed for a plain run", () => {
	expect(
		timelineOpeningOf([task("a", 1), task("b", 2)], [100, 120, 110]),
	).toBeNull();
});

test("opens on parallel branches", () => {
	expect(timelineOpeningOf([task("a", 1), task("b", 1)], [])).toBe(
		"parallel branches",
	);
	expect(timelineOpeningOf([task("a", 1), task("a", 1, "sub")], [])).toBeNull();
});

test("opens on a call over 3x the median, only with 3 calls or more", () => {
	expect(timelineOpeningOf([], [100, 100, 400])).toBe("a slow call");
	expect(timelineOpeningOf([], [100, 400])).toBeNull();
	expect(timelineOpeningOf([], [100, 100, 300])).toBeNull();
});
