// field-019#D18: a live recorded pid on a bound port that does not answer is busy, never a second instance.
import { afterAll, expect, test } from "bun:test";
import {
	InstanceBusy,
	joinedWhenAnswers,
	liveInstancePid,
} from "./busy-instance";
import type { InstanceRecord } from "./instance-record";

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
	const error = await joinedWhenAnswers(
		record,
		process.pid,
		async () => false,
		300,
	).catch((caught: unknown) => caught);
	expect(error).toBeInstanceOf(InstanceBusy);
	expect((error as Error).message).toBe(
		`instance busy (pid ${process.pid}) on :${record.port}, not answering`,
	);
	expect(performance.now() - started).toBeLessThan(2_000);
});

test("one that answers late is joined", async () => {
	const record = recordOnBoundPort();
	let asks = 0;
	const joined = await joinedWhenAnswers(
		record,
		process.pid,
		async () => ++asks >= 3,
		2_000,
	);
	expect(joined).toBe(record);
});
