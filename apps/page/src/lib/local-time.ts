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
