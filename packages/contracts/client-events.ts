// A run's out rows as both sides count and time them (findings#2.7): how many custom events they hold, where each stands
// on the outermost run's clock, the longest time nothing came.
import type { ClientOut, RangeClient, RangeRun } from "./index";

/** The events the rows hold: a joined text row its pieces, a folded step row its repeats, any other row one. */
export function eventCountOf(
	rows: Pick<ClientOut, "fragments" | "repeats">[],
): number {
	return rows.reduce(
		(sum, row) => sum + (row.fragments ?? row.repeats ?? 1),
		0,
	);
}

/**
 * Each out row of a run, or of one it called, on the outermost run's clock; `order`: where it stands among the others'
 * (`byOrder`), an event with no time after the one before it.
 */
export function placedOutOf(
	run: Pick<RangeRun, "startedAt">,
	reading: Pick<RangeClient, "nestedRun" | "startedAt" | "out">,
): { event: ClientOut; order: number }[] {
	const later =
		(Date.parse(reading.startedAt) - Date.parse(run.startedAt)) / 1000;
	let order = reading.nestedRun ? later : Number.NEGATIVE_INFINITY;
	return reading.out.map((event) => {
		if (event.atSeconds === undefined) return { event, order };
		order = event.atSeconds + later;
		return { event: { ...event, atSeconds: order }, order };
	});
}

export const byOrder = (one: { order: number }, other: { order: number }) =>
	one.order === other.order ? 0 : one.order - other.order;

/** What a row's time says of it, a page's own row too. */
type TimedEvents = Pick<ClientOut, "atSeconds" | "fragments" | "repeats">;

/** A row of several events says when its first came, not its last: how long after it the next one came is not known. */
export const isJoined = (row: TimedEvents): boolean =>
	(row.fragments ?? 1) > 1 || row.repeats !== undefined;

/**
 * The longest time with nothing received, when it is known: the times between single events are; after a joined row the
 * time is at most the distance to its first piece. While any such distance is longer, no longest is stated.
 */
export function longestSilenceOf<Row extends TimedEvents>(
	out: Row[],
): { row: Row; seconds: number } | undefined {
	const timed = out.filter((row) => row.atSeconds !== undefined);
	let known: { row: Row; seconds: number } | undefined;
	let unknown = 0;
	for (const [index, row] of timed.entries()) {
		const before = timed[index - 1];
		if (!before) continue;
		const seconds = (row.atSeconds ?? 0) - (before.atSeconds ?? 0);
		if (isJoined(before)) unknown = Math.max(unknown, seconds);
		else if (seconds > (known?.seconds ?? 0)) known = { row, seconds };
	}
	return known && known.seconds >= unknown ? known : undefined;
}
