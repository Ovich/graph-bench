// Each call's cache outcome and cause (cost-cache#D15, #D16, #D22) on a recorded capture: `research_py` run twice
// within a minute against the examples' stand-in (r1 writes, its second `think` a parallel double write; r2 reads),
// and r1's calls again six minutes later (its 5 min prefixes expired).
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CallCreation, Records } from "../../records";
import { CacheReading } from ".";

type StoredRow = Record<string, unknown>;
const capture = JSON.parse(
	readFileSync(
		join(import.meta.dir, "captures", "research-py-twice.json"),
		"utf8",
	),
) as { runs: StoredRow[]; calls: StoredRow[] };

const JSON_COLUMNS = new Set([
	"path",
	"params",
	"context",
	"response",
	"usage",
	"response_usage",
]);
const camel = (column: string) =>
	column.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

function creationOf(row: StoredRow): CallCreation {
	const call: Record<string, unknown> = {};
	for (const [column, value] of Object.entries(row)) {
		if (column === "graph_id" || column === "run_name" || column === "seq")
			continue;
		if (value === null) continue;
		call[camel(column)] = JSON_COLUMNS.has(column)
			? JSON.parse(value as string)
			: value;
	}
	return call as unknown as CallCreation;
}

/** The capture's runs into fresh records, each as `<name>` started at its time moved by `shiftMs`. */
function recordsOf(
	runs: { from: string; as: string; shiftMs: number }[],
	edit: (row: StoredRow) => StoredRow = (row) => row,
) {
	const home = mkdtempSync(join(tmpdir(), "gbench-cache-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	for (const { from, as, shiftMs } of runs) {
		const held = capture.runs.find((run) => run.name === from) as StoredRow;
		const run = { graphId: "research_py", name: as };
		records.runs.create({
			...run,
			threadId: `${held.thread_id}-${as}`,
			runId: as,
			startedBy: "graph-bench",
			byBench: true,
			worktree: "",
			commit: "",
			status: "success",
			startedAt: new Date(
				Date.parse(held.started_at as string) + shiftMs,
			).toISOString(),
		});
		for (const row of capture.calls.filter((call) => call.run_name === from))
			records.calls.add(run, {
				...creationOf(edit(row)),
				// a run's calls are its own: LangChain gives each send an id
				lcRunId: `${row.lc_run_id}-${as}`,
			});
	}
	return { records, context: { records } };
}

function heldRun(records: Records, name: string) {
	const run = records.runs.get({ graphId: "research_py", name });
	if (!run) throw new Error(`no run ${name}`);
	return run;
}

const outcomesOf = (cache: ReturnType<typeof CacheReading.ofRun>) =>
	cache.calls.map((call) => [call.call, call.outcome, call.cause]);

test("run twice within a minute: r1 writes each prefix first, its second think a parallel double write; r2 reads all four", () => {
	const { records, context } = recordsOf([
		{ from: "r1", as: "r1", shiftMs: 0 },
		{ from: "r2", as: "r2", shiftMs: 0 },
	]);
	const r1 = CacheReading.ofRun(context, heldRun(records, "r1"));
	expect(outcomesOf(r1)).toEqual([
		["0001", "written", "first write of this prefix"],
		["0002", "written", "first write of this prefix"],
		["0003", "double write", "a parallel call wrote the same prefix"],
		["0004", "written", "first write of this prefix"],
	]);
	expect(r1.doubleWrites.map((group) => group.calls)).toEqual([
		["0002", "0003"],
	]);
	expect(r1.doubleWrites[0]?.writtenTwice).toBe(r1.calls[2]?.written ?? -1);
	expect(r1.doubleWrites[0]?.addresses).toEqual([
		"research_py/r1/0002",
		"research_py/r1/0003",
	]);
	expect(r1.calls.map((call) => call.missed)).toEqual([
		undefined,
		undefined,
		r1.calls[2]?.written ?? -1,
		undefined,
	]);
	const r2 = CacheReading.ofRun(context, heldRun(records, "r2"));
	expect(r2.calls.map((call) => call.outcome)).toEqual([
		"read",
		"read",
		"read",
		"read",
	]);
	expect(r2.share).toBeGreaterThan(0);
});

/** The two parallel `think` calls (2 and 3), made alike up to their last marker, each end on a user part with its own marker, its text chosen by call number. */
function endingOn(
	textOf: (n: number) => string,
): (row: StoredRow) => StoredRow {
	return (row) => {
		const n = Number(row.n);
		if (row.run_name !== "r1" || (n !== 2 && n !== 3)) return row;
		const messages = JSON.parse(row.context as string) as {
			role: string;
			parts: object[];
		}[];
		// the two calls differ only by their own part of the topic: made alike, they share all but the last marker
		for (const message of messages)
			if (message.role === "user")
				message.parts = [{ type: "text", text: "the same question" }];
		messages.push({
			role: "user",
			parts: [
				{ type: "text", text: textOf(n), cacheControl: { type: "ephemeral" } },
			],
		});
		return { ...row, context: JSON.stringify(messages) };
	};
}

const doubleWritesOf = (edit: (row: StoredRow) => StoredRow) => {
	const { records, context } = recordsOf(
		[{ from: "r1", as: "r1", shiftMs: 0 }],
		edit,
	);
	return CacheReading.ofRun(context, heldRun(records, "r1")).doubleWrites.map(
		(group) => group.calls,
	);
};

test("two parallel calls ending on the same marked prefix are still a double write", () => {
	expect(doubleWritesOf(endingOn(() => "same ending"))).toEqual([
		["0002", "0003"],
	]);
});

test("a beginning two parallel calls share, ending on different marked prefixes, is a double write of the shared part (F5; D23 gave it up)", () => {
	expect(
		doubleWritesOf(endingOn((n) => (n === 2 ? "one ending" : "other ending"))),
	).toEqual([["0002", "0003"]]);
});

test("the same calls again six minutes later: their 5 min prefixes expired", () => {
	const { records, context } = recordsOf([
		{ from: "r1", as: "r1", shiftMs: 0 },
		{ from: "r1", as: "r1-later", shiftMs: 6 * 60_000 },
	]);
	const later = CacheReading.ofRun(context, heldRun(records, "r1-later"));
	const causes = new Map(later.calls.map((call) => [call.call, call.cause]));
	expect(causes.get("0002")).toBe("the prefix expired");
	expect(causes.get("0004")).toBe("the prefix expired");
	// all it wrote was there until it expired: told apart from what is missed
	const last = later.calls.at(-1);
	expect(last?.expired).toBe(last?.written ?? -1);
	expect(last?.missed).toBeUndefined();
	expect(later.expired?.saved).toBeGreaterThan(0);
});

test("the project's calls are read again once a run is added: the kept reading never goes stale", () => {
	const { records, context } = recordsOf([
		{ from: "r1", as: "r1", shiftMs: 0 },
	]);
	expect(
		CacheReading.ofRun(context, heldRun(records, "r1")).calls,
	).toHaveLength(4);
	const held = capture.runs.find((run) => run.name === "r2") as StoredRow;
	const r2 = { graphId: "research_py", name: "r2" };
	records.runs.create({
		...r2,
		threadId: `${held.thread_id}-r2`,
		runId: "r2",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		status: "success",
		startedAt: held.started_at as string,
	});
	for (const row of capture.calls.filter((call) => call.run_name === "r2"))
		records.calls.add(r2, creationOf(row));
	expect(
		CacheReading.ofRun(context, heldRun(records, "r2")).calls.map(
			(call) => call.outcome,
		),
	).toEqual(["read", "read", "read", "read"]);
});
