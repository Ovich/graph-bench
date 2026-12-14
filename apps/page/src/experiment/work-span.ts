const MINUTE = 60_000;

/** `15 min`, `2 h 10 min`, `3 days`: how long work went on, or paused. */
export function workSpanWordsOf(ms: number): string {
	const minutes = Math.round(ms / MINUTE);
	if (minutes < 60) return `${minutes} min`;
	const hours = Math.floor(minutes / 60);
	if (hours >= 48) return `${Math.round(hours / 24)} days`;
	return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}
