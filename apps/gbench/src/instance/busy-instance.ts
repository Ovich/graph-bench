// A recorded instance whose process lives and holds its port but does not answer yet, a slow read of its records
// (field-019#D18): joined once it answers, never replaced by a second instance on another port.
import { processIsAlive } from "../lib/process-alive";
import { portIsFree } from "./folder-port";
import type { InstanceRecord } from "./instance-record";

/** A live instance on its port that did not answer within the bound: `gbench --stop` is the fix. */
export class InstanceBusy extends Error {
	constructor(
		readonly pid: number,
		readonly port: number,
	) {
		super(`instance busy (pid ${pid}) on :${port}, not answering`);
	}
}

/** The recorded pid when its process lives and the recorded port is bound: the instance, answering or not. */
export function liveInstancePid(record: InstanceRecord | null): number | null {
	return record?.pid != null &&
		processIsAlive(record.pid) &&
		!portIsFree(record.port)
		? record.pid
		: null;
}

/**
 * Waits up to `limitMs` for the live instance to answer. Joined when it does; `InstanceBusy` when it does not, so the
 * caller never starts a second instance on another port.
 */
export async function joinedWhenAnswers(
	record: InstanceRecord,
	pid: number,
	answers: (record: InstanceRecord) => Promise<boolean>,
	limitMs: number,
): Promise<InstanceRecord> {
	const deadline = performance.now() + limitMs;
	do {
		if (await answers(record)) return record;
		await Bun.sleep(BUSY_RETRY_PAUSE_MS);
	} while (performance.now() < deadline);
	throw new InstanceBusy(pid, record.port);
}

const BUSY_RETRY_PAUSE_MS = 100;
