// A `change` event matched to the state write it announces (one-design#D4, #D15).
import type { ClientMatch, ClientOut } from "./client-types";

/** A channel a task of the run wrote, at the task's step. */
export interface StateWrite {
	channel: string;
	step: number;
}

const isPayload = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** The channel a change names: its `channel` field, else the payload's first key. */
function targetOf(payload: unknown): string | undefined {
	if (!isPayload(payload)) return undefined;
	if (typeof payload.channel === "string") return payload.channel;
	return Object.keys(payload)[0];
}

/** The latest write of the channel at a step <= the event's. */
function latestWrite(
	writes: StateWrite[],
	channel: string,
	step: number,
): StateWrite | undefined {
	let latest: StateWrite | undefined;
	for (const write of writes)
		if (write.channel === channel && write.step <= step)
			if (latest === undefined || write.step >= latest.step) latest = write;
	return latest;
}

function matchOf(
	writes: StateWrite[],
	target: string,
	step: number,
): ClientMatch | undefined {
	const exact = latestWrite(writes, target, step);
	if (exact) return exact;
	const wanted = target.toLowerCase();
	const containing = [
		...new Set(
			writes
				.filter(
					(write) =>
						write.step <= step && write.channel.toLowerCase().includes(wanted),
				)
				.map((write) => write.channel),
		),
	].sort((a, b) => a.length - b.length);
	const channel = containing[0];
	return channel === undefined ? undefined : latestWrite(writes, channel, step);
}

/** Sets `match` (and `mismatch`) on each `change` row; every other row keeps `match: null`. */
export function matchChanges(rows: ClientOut[], writes: StateWrite[]): void {
	for (const row of rows) {
		if (row.kind !== "change") continue;
		const target = targetOf(row.payload);
		const found =
			target === undefined ? undefined : matchOf(writes, target, row.step);
		if (found) row.match = { channel: found.channel, step: found.step };
		else {
			row.mismatch = "no state write";
			if (target !== undefined) row.looked = target;
		}
	}
}
