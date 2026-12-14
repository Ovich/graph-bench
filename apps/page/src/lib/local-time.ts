// A moment as the page writes it: one zone, the person's local, in every place and in Activity (experience-fixes#D16).

/** `07:55:59`, or `07:55` at minutes, in the browser's own zone. */
export function localTimeOf(
	iso: string,
	precision: "seconds" | "minutes" = "seconds",
): string {
	return new Date(iso).toLocaleTimeString(
		[],
		precision === "seconds"
			? { hour12: false }
			: { hour12: false, hour: "2-digit", minute: "2-digit" },
	);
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
				day: at.toLocaleDateString([], { day: "numeric", month: "short" }),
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
	new Date(iso).toLocaleString([], {
		dateStyle: "full",
		timeStyle: "medium",
		hour12: false,
	});
