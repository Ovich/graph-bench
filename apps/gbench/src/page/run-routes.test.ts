// A run, a replay and a range answered by the page's thread: every address its own, a run read while the hook writes at most
// one tick late, and nothing written by the asking (page-apart#D1, #D8).
import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { CallDetail, RangeAnswerOf } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { callLines, tagsOf } from "../calls/capture-fixture-files";
import { CAPTURE_INTAKE_EVERY_MS } from "../calls/consts";
import { threadServed } from "./thread.fixture";

const stops: (() => void)[] = [];
afterEach(() => {
	for (const stop of stops.splice(0)) stop();
});

const RUN = { graphId: "agent", name: "r1" };
const PID = 4242;
/** What a tick takes beyond its interval, on a machine at work. */
const TICK_MARGIN_MS = 1_500;

/** The thread on a project with one run and its two model calls, the hook's lines of them not written yet. */
async function runServed() {
	const served = await threadServed();
	const { records, at } = served;
	records.runs.create({
		...RUN,
		threadId: "t1",
		runId: "lg-run-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt: new Date().toISOString(),
	});
	for (const n of [1, 2])
		records.calls.add(RUN, {
			kind: "model",
			n,
			node: `think${n}`,
			path: [`think${n}`],
			step: n,
			state: "ended",
			source: "live",
		});
	const { captureFolder, recordsFolder } = records.project;
	mkdirSync(captureFolder, { recursive: true });
	const hookWrites = (n: number) =>
		appendFileSync(
			join(captureFolder, `${PID}.jsonl`),
			`${callLines(PID, n, Date.now(), tagsOf(`think${n}`, { step: n })).join("\n")}\n`,
		);
	const other = new Database(join(recordsFolder, "records.sqlite"), {
		readonly: true,
	});
	stops.push(() => other.close());
	/** Moves with any write another connection makes. */
	const writesSeen = () =>
		other.query<{ data_version: number }, []>("PRAGMA data_version").get()
			?.data_version;
	const read = async <Answer>(path: string) =>
		(await (await fetch(`${at}${path}`)).json()) as Answer;
	return { ...served, hookWrites, writesSeen, read };
}

const PATHS = [
	"/api/runs?graph=agent",
	"/api/runs/agent/r1",
	"/api/runs/agent/r1/calls",
	"/api/runs/agent/r1/calls/1",
	"/api/runs/agent/r1/client",
	"/api/runs/agent/r1/cost",
	"/api/runs/agent/r1/cache",
	"/api/runs/agent/r1/store",
	"/api/state/agent/r1",
	"/api/state/agent/r1/head",
	"/api/range/calls",
	"/api/range/graph",
];

test("every address of a run and of a range is the thread's own, and says what it has no answer to", async () => {
	const { at, asked, faults } = await runServed();
	for (const path of PATHS)
		expect([path, (await fetch(`${at}${path}`)).status]).toEqual([path, 200]);
	const unanswered: [string, string][] = [
		["/api/runs/agent/r9", "no run agent/r9"],
		["/api/runs/agent/r1/calls/7", "no call agent/r1/7"],
		["/api/range/none", "no view none of a range"],
		["/api/range/calls?replay=r1", "no replay r1"],
	];
	for (const [path, words] of unanswered) {
		const answer = await fetch(`${at}${path}`);
		expect([answer.status, await answer.text()]).toEqual([404, words]);
	}
	expect(asked).toEqual([]);
	expect(faults).toEqual([]);
});

test("a run read while the hook writes is at most one tick late, and reading it writes nothing", async () => {
	const { records, read, hookWrites, writesSeen } = await runServed();
	const isCaptured = async (n: number) =>
		(await read<CallDetail>(`/api/runs/agent/r1/calls/${n}`)).captured;
	expect(await isCaptured(1)).toBeFalsy();
	hookWrites(1);
	const before = writesSeen();
	for (const path of PATHS) await read(path);
	// the hook's lines are the machinery's to take in, never a reading's
	expect(await isCaptured(1)).toBeFalsy();
	expect(writesSeen()).toBe(before);
	const intake = Calls.captured.startIntake(records, {
		folder: records.project.captureFolder,
	});
	stops.push(intake.stop);
	expect(await isCaptured(1)).toBeTruthy();
	hookWrites(2);
	const since = Date.now();
	while (!(await isCaptured(2))) {
		expect(Date.now() - since).toBeLessThan(
			CAPTURE_INTAKE_EVERY_MS + TICK_MARGIN_MS,
		);
		await Bun.sleep(50);
	}
	expect(writesSeen()).not.toBe(before);
});

test("runs purged and made again under the same names are read anew", async () => {
	const { records, read } = await runServed();
	const inRange = async () =>
		(await read<RangeAnswerOf<"calls">>("/api/range/calls")).runs.map(
			({ threadId, calls }) => [threadId, calls],
		);
	expect(await inRange()).toEqual([["t1", 2]]);
	records.purgeEverything();
	expect(await inRange()).toEqual([]);
	records.runs.create({
		...RUN,
		threadId: "t2",
		runId: "lg-run-2",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt: new Date().toISOString(),
	});
	expect(await inRange()).toEqual([["t2", 0]]);
});
