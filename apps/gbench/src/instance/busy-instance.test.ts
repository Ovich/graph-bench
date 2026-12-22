// field-019#D18: a live recorded pid on a bound port that does not answer is busy, never a second instance.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answerOfBusy, InstanceBusy, liveInstancePid } from "./busy-instance";
import {
	type InstanceRecord,
	releaseStartLock,
	takeStartLock,
} from "./instance-record";

const holders: Array<{ stop(force?: boolean): void }> = [];
afterAll(() => {
	for (const holder of holders) holder.stop(true);
});

function recordOnBoundPort(): InstanceRecord {
	const holder = Bun.listen({
		hostname: "127.0.0.1",
		port: 0,
		socket: { data() {} },
	});
	holders.push(holder);
	return {
		folder: "f",
		port: holder.port,
		secret: "s",
		pid: process.pid,
		startedAt: "2026-12-10T10:00:00Z",
	};
}

test("a live pid on a bound port is the instance; a dead pid or a free port is not", () => {
	const record = recordOnBoundPort();
	expect(liveInstancePid(record)).toBe(process.pid);
	expect(liveInstancePid({ ...record, pid: null })).toBeNull();
	expect(liveInstancePid({ ...record, pid: 2_147_483_000 })).toBeNull();
	expect(liveInstancePid({ ...record, port: 47_099 })).toBeNull();
});

test("one that never answers gives instance busy (pid N) after the bounded wait", async () => {
	const record = recordOnBoundPort();
	const started = performance.now();
	const error = await answerOfBusy(
		record,
		process.pid,
		async () => null,
		300,
	).catch((caught: unknown) => caught);
	expect(error).toBeInstanceOf(InstanceBusy);
	expect((error as Error).message).toBe(
		`instance busy (pid ${process.pid}) on :${record.port}: no answer in time; not started: run the same line again`,
	);
	expect(performance.now() - started).toBeLessThan(2_000);
});

test("one that answers late is joined", async () => {
	const record = recordOnBoundPort();
	let asks = 0;
	const joined = await answerOfBusy(
		record,
		process.pid,
		async () => (++asks >= 3 ? "ping" : null),
		2_000,
	);
	expect(joined).toBe("ping");
});

test("one whose process ended meanwhile is waited for no longer", async () => {
	const child = Bun.spawn(["bun", "-e", "setTimeout(() => {}, 300)"], {
		windowsHide: true,
	});
	const answer = await answerOfBusy(
		recordOnBoundPort(),
		child.pid,
		async () => null,
		20_000,
	);
	expect(answer).toBeNull();
});

test("a start lock already gone, or never taken, is released without an error; taken once at a time", () => {
	const home = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-lock-"));
	try {
		releaseStartLock("f");
		expect(takeStartLock("f", 1_000)).toBe(true);
		expect(takeStartLock("f", 1_000)).toBe(false);
		releaseStartLock("f");
		releaseStartLock("f");
		expect(takeStartLock("f", 1_000)).toBe(true);
	} finally {
		if (home === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = home;
	}
});

/** An instance that answers its ping `lagMs` late, as one busy with 14 runs' streams. */
function laggingInstance(lagMs: number): InstanceRecord {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: async () => {
			await Bun.sleep(lagMs);
			return Response.json({ folder: "f", pid: process.pid });
		},
	});
	holders.push(server);
	return { ...recordOnBoundPort(), port: server.port as number };
}

test("T38: 14 commands at once against an instance 1.5 s late each reach it; one past the bound is told not started, exit 3", async () => {
	const { pingOf } = await import(".");
	const { verbFailureAnswer } = await import("./verb-failure-answer");
	const late = laggingInstance(1_500);
	const reached = await Promise.all(
		Array.from({ length: 14 }, () =>
			answerOfBusy(late, process.pid, pingOf, 5_000),
		),
	);
	expect(reached.every((ping) => ping !== null)).toBe(true);
	const tooLate = laggingInstance(3_000);
	const told = await Promise.all(
		Array.from({ length: 14 }, () =>
			answerOfBusy(tooLate, process.pid, pingOf, 1_000).catch(
				(error: unknown) =>
					verbFailureAnswer(error, "gbench://project", ["run", "intake"]),
			),
		),
	);
	for (const answer of told)
		expect(answer).toMatchObject({
			kind: "not-started",
			exit: 3,
			next: ["gbench run intake"],
		});
	expect(JSON.stringify(told[0])).toContain(
		"not started: run the same line again",
	);
}, 30_000);
