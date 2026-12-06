// A `change` event matched to the state write it announces (one-design#D4, #D15).
import type { ClientMatch, ClientOut } from "./client-types";

/** A channel a task of the run wrote, at the task's step, and the node that ran it. */
export interface StateWrite {
	channel: string;
	step: number;
	node: string;
}

const isPayload = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * What a change names, in the order tried: its `channel` field, the `kind` of the object it nests, its first key (not
 * `kind`, `channel` or the nesting key itself).
 */
export function namesOf(payload: unknown): string[] {
	if (!isPayload(payload)) return [];
	const nesting = Object.entries(payload).find(
		([, value]) => isPayload(value) && typeof value.kind === "string",
	);
	const names: unknown[] = [
		payload.channel,
		isPayload(nesting?.[1]) ? nesting[1].kind : undefined,
		Object.keys(payload).find(
			(key) => key !== "kind" && key !== "channel" && key !== nesting?.[0],
		),
	];
	return [
		...new Set(
			names.filter(
				(name): name is string => typeof name === "string" && name !== "",
			),
		),
	];
}

/** Dots, dashes, underscores and case apart: `a.b`, `a-b`, `a_b` and `aB` are one name. */
const normalised = (name: string): string =>
	name.toLowerCase().replace(/[^a-z0-9]/g, "");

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

/** A channel of the run whose name is `name`, or else holds it; the shortest such, written at a step <= the event's. */
function byNameOf(
	writes: StateWrite[],
	name: string,
	step: number,
): StateWrite | undefined {
	const wanted = normalised(name);
	const channels = [
		...new Set(
			writes
				.filter((write) => write.step <= step)
				.map((write) => write.channel),
		),
	];
	const exact = channels.find((channel) => normalised(channel) === wanted);
	const channel =
		exact ??
		channels
			.filter((each) => normalised(each).includes(wanted))
			.sort((a, b) => a.length - b.length)[0];
	return channel === undefined ? undefined : latestWrite(writes, channel, step);
}

/** Failing a name, any channel the same node wrote at the event's step. */
function byNodeOf(
	writes: StateWrite[],
	node: string,
	step: number,
): StateWrite | undefined {
	return writes.find((write) => write.node === node && write.step === step);
}

function matchOf(
	writes: StateWrite[],
	names: string[],
	node: string,
	step: number,
): ClientMatch | undefined {
	for (const name of names) {
		const found = byNameOf(writes, name, step);
		if (found) return found;
	}
	return byNodeOf(writes, node, step);
}

/** Sets `match` (and `mismatch`, `looked`) on each `change` row; every other row keeps `match: null`. */
export function matchChanges(rows: ClientOut[], writes: StateWrite[]): void {
	for (const row of rows) {
		if (row.kind !== "change") continue;
		const names = namesOf(row.payload);
		const found = matchOf(writes, names, row.node, row.step);
		if (found) row.match = { channel: found.channel, step: found.step };
		else {
			row.mismatch = "no state write";
			if (names[0] !== undefined) row.looked = names[0];
		}
	}
}
