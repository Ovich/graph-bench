// A moment as answers say it (T15): the machine's local time to the minute, never UTC's ISO text.

/** `2026-12-22 02:20`; what is no date stays as it is. */
export function localTimeText(iso: string): string {
	const at = new Date(iso);
	return Number.isNaN(at.getTime())
		? iso
		: at.toLocaleString("sv-SE").slice(0, 16);
}

/** D4-8: `08:23` for a moment of today, as every other time of the day is said; `2026-12-22 02:20` for an older day. */
export function localTimeOfDayText(iso: string, now = Date.now()): string {
	const said = localTimeText(iso);
	return said.slice(0, 10) ===
		localTimeText(new Date(now).toISOString()).slice(0, 10)
		? said.slice(11)
		: said;
}

/** A day of this machine's: from its midnight to the next one, as moments. */
export interface LocalDay {
	startedAt: string;
	endsAt: string;
}

/** `2026-12`, the month of a moment on this machine. */
export const localMonthOf = (at: Date): string =>
	localTimeText(at.toISOString()).slice(0, 7);

export function localDayOf(now: Date): LocalDay {
	const midnight = (days: number) =>
		new Date(
			now.getFullYear(),
			now.getMonth(),
			now.getDate() + days,
		).toISOString();
	return { startedAt: midnight(0), endsAt: midnight(1) };
}
