// A moment as the page writes it: one zone, the person's local, in every place and in Activity (experience-fixes#D16).

// made once: a list writes hundreds of moments each time it is drawn, and making one is most of the work
const SECONDS = new Intl.DateTimeFormat([], {
	hour12: false,
	hour: "numeric",
	minute: "numeric",
	second: "numeric",
});
const MINUTES = new Intl.DateTimeFormat([], {
	hour12: false,
	hour: "2-digit",
	minute: "2-digit",
});
const DAY = new Intl.DateTimeFormat([], { day: "numeric", month: "short" });
const WHOLE = new Intl.DateTimeFormat([], {
	dateStyle: "full",
	timeStyle: "medium",
	hour12: false,
});

/** `07:55:59`, or `07:55` at minutes, in the browser's own zone. */
export function localTimeOf(
	iso: string,
	precision: "seconds" | "minutes" = "seconds",
): string {
	return (precision === "seconds" ? SECONDS : MINUTES).format(new Date(iso));
}

/** A moment in a list or beside words: the time today, the day before it on another day. */
export function momentOf(
	iso: string,
	now = new Date(),
): { day?: string; time: string } {
	const at = new Date(iso);
	const time = localTimeOf(iso, "minutes");
	return at.toDateString() === now.toDateString()
		? { time }
		: {
				day: DAY.format(at),
				time,
			};
}

/** The same as words: `14:47`, or `13 Dec 14:47`. */
export function momentWordsOf(iso: string): string {
	const { day, time } = momentOf(iso);
	return day ? `${day} ${time}` : time;
}

/** The whole date and time, for a title. */
export const wholeMomentOf = (iso: string): string =>
	WHOLE.format(new Date(iso));

/** How long since a moment: `12 min`, `2 h 5 min`, `<1 min` in its first minute. */
export function sinceWords(since: string | undefined, now: number): string {
	if (!since) return "";
	const minutes = Math.floor((now - Date.parse(since)) / 60_000);
	if (minutes < 1) return "<1 min";
	return minutes < 60
		? `${minutes} min`
		: `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
