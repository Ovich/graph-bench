// A moment as answers say it (T15): the machine's local time to the minute, never UTC's ISO text.

/** `2026-12-22 02:20`; what is no date stays as it is. */
export function localTimeText(iso: string): string {
	const at = new Date(iso);
	return Number.isNaN(at.getTime())
		? iso
		: at.toLocaleString("sv-SE").slice(0, 16);
}
