// A channel's log as the page lists it (large-state US3, field-017#D4): one row per write of the instance's answer,
// the same count as `show <graph>/thread:<id> --channel <c>`; nothing merged, nothing repeated. A row's key is its
// place in the answer, never its address: two writes may share an address, and a shared key repeats or drops rows.
import type { ChannelWrite } from "@graph-bench/contracts";
import { matchesFilter } from "./state-text";

export type ChannelLogRow = { key: number; write: ChannelWrite };

/** Every write of the answer that matches the filter, each with the place it holds in the answer. */
export function channelLogRows(
	writes: readonly ChannelWrite[],
	filter: string,
): ChannelLogRow[] {
	return writes
		.map((write, key) => ({ key, write }))
		.filter(({ write }) =>
			matchesFilter(filter, write.address, write.summary, write.writer ?? ""),
		);
}
