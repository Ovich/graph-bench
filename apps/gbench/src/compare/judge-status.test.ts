import { expect, test } from "bun:test";
import { mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ComparisonRecord, PairRecord } from "../records";
import { judgeFilesStatus, judgesInLines, QUIET_MS } from "./judge-status";

const side = { variant: "v", n: 1, text: "x" } as unknown as PairRecord["a"];
const pair = (n: number, file: number): PairRecord => ({
	n,
	blindId: `p${n}`,
	case: `c${n}`,
	a: side,
	b: side,
	first: "a",
	file,
});
const pick = (id: string) =>
	JSON.stringify({
		pair: id,
		better: "1",
		grades_1: { clear: 6 },
		grades_2: { clear: 5 },
		why: "w",
	});

test("a judge file is in once every pair has a pick; half written is writing, then failed once quiet; absent is out", () => {
	const folder = mkdtempSync(join(tmpdir(), "judge-status-"));
	const files = [1, 2, 3, 4].map((at) => join(folder, `judge-${at}.txt`));
	const record = {
		id: 1,
		setup: { files, criteria: [{ name: "clear", asks: "?" }] },
	} as unknown as ComparisonRecord;
	const pairs = [
		pair(1, 1),
		pair(2, 1),
		pair(3, 2),
		pair(4, 2),
		pair(5, 3),
		pair(6, 3),
	];
	writeFileSync(
		join(folder, "picks-1.jsonl"),
		`${pick("p1")}\n${pick("p2")}\n`,
	);
	writeFileSync(
		join(folder, "picks-2.jsonl"),
		`${pick("p3")}\n{"pair":"p4","bet`,
	);
	writeFileSync(join(folder, "picks-3.jsonl"), `${pick("p5")}\n`);
	const old = (Date.now() - QUIET_MS - 1_000) / 1_000;
	utimesSync(join(folder, "picks-3.jsonl"), old, old);
	const status = judgeFilesStatus(record, pairs);
	expect(status.map((each) => each.state)).toEqual([
		"in",
		"writing",
		"failed",
		"out",
	]);
	expect(status[2]?.why).toBe("1 of 2 answered");
	expect(judgesInLines(status)).toEqual([
		"1 of 4 judges in",
		`judge file ${files[2]} failed: 1 of 2 answered; run its judge again on the same file`,
	]);
});

test("v2-F14: judges in by kind, a kind with none left out: single graders alone say `6 single`", () => {
	const single = (state: "in" | "out") =>
		({ path: "single-no-bs-1.txt", kind: "own", state }) as const;
	expect(judgesInLines([single("in"), single("in"), single("out")])).toEqual([
		"2 of 3 judges in: 3 single",
	]);
	expect(
		judgesInLines([
			{ path: "judge-1.txt", kind: "picking", state: "in" },
			single("out"),
		]),
	).toEqual(["1 of 2 judges in: 1 picking, 1 single"]);
});
