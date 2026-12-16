// How many custom events a run's out rows hold, as both sides count them (findings#2.7).
import type { ClientOut } from "./index";

/** The events the rows hold: a joined text row its pieces, a folded step row its repeats, any other row one. */
export function eventCountOf(
	rows: Pick<ClientOut, "fragments" | "repeats">[],
): number {
	return rows.reduce(
		(sum, row) => sum + (row.fragments ?? row.repeats ?? 1),
		0,
	);
}
