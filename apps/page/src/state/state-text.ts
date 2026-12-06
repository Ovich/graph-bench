import type { ChannelWrite } from "@graph-bench/contracts";

// The State tool's words and read paths, shared by its modes.

export const statePathOf = (graphId: string, runName: string) =>
	`/api/state/${encodeURIComponent(graphId)}/${encodeURIComponent(runName)}`;

/** Dollars as the page says them (D16): under $0.0001 as `< $0.0001`. */
export const usd = (amount: number | null) =>
	amount === null
		? "—"
		: amount > 0 && amount < 0.0001
			? "< $0.0001"
			: `$${amount.toFixed(amount < 0.01 ? 4 : 2)}`;
export const seconds = (ms: number | null) =>
	ms === null ? "—" : `${(ms / 1000).toFixed(1)} s`;
export const clock = (at: string) => new Date(at).toLocaleTimeString();

/** Whether a row's text holds the `/` filter (case ignored); every row when the filter is empty. */
export const matchesFilter = (filter: string, ...texts: string[]) => {
	const wanted = filter.trim().toLowerCase();
	return !wanted || texts.some((text) => text.toLowerCase().includes(wanted));
};

/** A channel's log as the page lists it: each write (one address) once, in thread order then step order (US3, D4). */
export function eachWriteOnce(writes: ChannelWrite[]): ChannelWrite[] {
	const seen = new Set<string>();
	return writes
		.filter((write) => !seen.has(write.address) && seen.add(write.address))
		.sort((left, right) => left.turn - right.turn || left.step - right.step);
}
