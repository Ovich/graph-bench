// T93, money never lost on a purge: what the purged captured calls cost still counts on the budget, read on a cold
// instance (nothing priced before the purge) and after a restart (nothing remembered from before it).
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { Calls } from "../calls";
import {
	callLines,
	clock,
	folderWith,
	NOW,
	tagsOf,
} from "../calls/capture-fixture-files";
import { spendingOf } from "../cost";
import { setDailyBudget } from "../cost/daily-budget";
import { forgetEndedRunDollars } from "../cost/spending-cap";
import { purgeVerb } from "./purge-verb";

/** A pid no live process has, so its capture file is an ended process's. */
const DEAD_PID = 999_999_991;
const PRICED = '{"model":"claude-haiku-5-5"}';

/** A capped project with one ended run gbench started, its two model calls captured by the hook. */
function benchWithCapturedRun() {
	const { records, intake, file, folder } = folderWith();
	setDailyBudget(
		records,
		5,
		"five dollars",
		new Date(NOW - 86_400_000).toISOString(),
	);
	records.recordings.start();
	const run = { graphId: "agent", name: "r1" };
	records.runs.create({
		...run,
		threadId: "t1",
		runId: "lg-run-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt: new Date(NOW - 3_600_000).toISOString(),
	});
	records.runs.update(run, {
		status: "success",
		endedAt: new Date(NOW - 3_000_000).toISOString(),
	});
	records.recordings.stop();
	writeFileSync(
		file(DEAD_PID),
		`${[
			...callLines(DEAD_PID, 1, NOW - 3_500_000, tagsOf("think"), {
				request: PRICED,
			}),
			...callLines(DEAD_PID, 2, NOW - 3_400_000, tagsOf("write"), {
				request: PRICED,
			}),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	const later = { folder, clock, authHeader: undefined, records };
	return { records, context: later };
}

const purgeRequest = (
	args: string[],
	flags: Record<string, string | boolean> = {},
) => ({ verb: "purge" as const, args, flags, folder: "" });

const FORMS: [string, string[], Record<string, string | boolean>][] = [
	["every graph's", [], {}],
	["<graph>", ["agent"], {}],
	["<graph>/<run>", ["agent/r1"], {}],
	["<graph>/thread:<id>", ["agent/thread:t1"], {}],
	["--older-than", [], { "older-than": "1d" }],
];

for (const [form, args, flags] of FORMS)
	test(`T93: purge ${form} on a cold instance: the budget unchanged, after a restart too`, async () => {
		const { records, context } = benchWithCapturedRun();
		const before = spendingOf(records)?.spent;
		expect(before?.recordings).toBeGreaterThan(0);
		// cold: nothing priced in this instance before the purge
		forgetEndedRunDollars(records);
		const clockLater =
			form === "--older-than"
				? { ...context, clock: () => new Date(NOW + 2 * 86_400_000) }
				: context;
		const purged = await purgeVerb(clockLater, purgeRequest(args, flags));
		expect(purged.exit).toBe(0);
		expect(records.captured.count()).toBe(0);
		expect(spendingOf(records)?.spent).toEqual(before);
		// a restart remembers nothing priced before
		forgetEndedRunDollars(records);
		expect(spendingOf(records)?.spent).toEqual(before);
	});

test("T93: a purge clears the ended runs' dollars the instance kept, so a warm one counts what it purged too", async () => {
	const { records, context } = benchWithCapturedRun();
	const before = spendingOf(records)?.spent;
	expect(before?.recordings).toBeGreaterThan(0);
	// warm: the ended run's dollars kept, then its calls purged
	expect((await purgeVerb(context, purgeRequest(["agent/r1"]))).exit).toBe(0);
	forgetEndedRunDollars(records);
	expect(spendingOf(records)?.spent).toEqual(before);
});

test("T93: an ended run's dollars are kept by its runId, never taken for another run given the same name", () => {
	const { records } = benchWithCapturedRun();
	expect(spendingOf(records)?.spent.recordings).toBeGreaterThan(0);
	const gone = records.runsBefore(new Date(NOW + 1000));
	records.deleteRuns(gone.runs);
	records.recordings.start();
	records.runs.create({
		graphId: "agent",
		name: "r1",
		threadId: "t2",
		runId: "lg-run-2",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt: new Date(NOW - 1_000_000).toISOString(),
	});
	records.runs.update(
		{ graphId: "agent", name: "r1" },
		{ status: "success", endedAt: new Date(NOW - 900_000).toISOString() },
	);
	expect(spendingOf(records)?.spent.recordings).toBe(0);
});
