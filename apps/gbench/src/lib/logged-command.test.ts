// A version's server log is new at each start, the last few before it kept beside it, each cut to its end past a size:
// a try that failed can still be read after the server was started again.
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendRotated, keepEarlier } from "./logged-command";

test("each start's log kept as .1, .2, .3, the oldest dropped", () => {
	const log = join(mkdtempSync(join(tmpdir(), "gbench-logs-")), "v12.log");
	for (const start of [1, 2, 3, 4, 5]) {
		keepEarlier(log);
		writeFileSync(log, `start ${start}`);
	}
	expect(readFileSync(log, "utf8")).toBe("start 5");
	expect(
		[1, 2, 3].map((n) =>
			readFileSync(log.replace(".log", `.${n}.log`), "utf8"),
		),
	).toEqual(["start 4", "start 3", "start 2"]);
	expect(existsSync(log.replace(".log", ".4.log"))).toBe(false);
});

test("a log past its bound is kept by its end", () => {
	const log = join(mkdtempSync(join(tmpdir(), "gbench-logs-")), "v1.log");
	writeFileSync(log, `${"x".repeat(2_500_000)}the error at the end`);
	keepEarlier(log);
	const kept = readFileSync(log.replace(".log", ".1.log"), "utf8");
	expect(kept.length).toBe(2_000_000);
	expect(kept).toEndWith("the error at the end");
	expect(existsSync(log)).toBe(false);
});

test("T59b: a log appended to for ever (the instance's) rotates past its bound, three kept before it", () => {
	const log = join(mkdtempSync(join(tmpdir(), "gbench-logs-")), "instance.log");
	for (const n of [1, 2, 3, 4, 5])
		appendRotated(log, `${"x".repeat(2_000_000)}failure ${n}`);
	appendRotated(log, "the last failure");
	expect(readFileSync(log, "utf8")).toBe("the last failure");
	expect(
		[1, 2, 3].map((n) =>
			readFileSync(log.replace(".log", `.${n}.log`), "utf8").slice(-9),
		),
	).toEqual(["failure 5", "failure 4", "failure 3"]);
	expect(existsSync(log.replace(".log", ".4.log"))).toBe(false);
});
