// The index's words (index slice #1242): sizes, ages, the cutoff, and one purge's result in a line.
import type {
	ProjectEntry,
	PurgeOlderAnswer,
	PurgeOlderResult,
} from "@graph-bench/contracts";

/** A project in a line of words; beside another of its name, with what tells it apart. */
export const projectWords = ({
	name,
	within,
}: Pick<ProjectEntry, "name" | "within">): string =>
	within ? `${name} · ${within}` : name;

export function sizeWords(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
	if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
	return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function agoWords(iso: string, now: number = Date.now()): string {
	const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
	if (seconds < 60) return "just now";
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return `${minutes} min ago`;
	const hours = Math.round(minutes / 60);
	if (hours < 48) return `${hours} h ago`;
	return `${Math.round(hours / 24)} d ago`;
}

/** The panel's choice as the verb takes it: `1d`, `1w`, or a number and `h`/`d` (`36h`). */
export function cutoffOf(
	choice: "1d" | "1w" | "custom",
	count: number,
	unit: "h" | "d",
): string {
	return choice === "custom"
		? `${Math.max(1, Math.floor(count) || 1)}${unit}`
		: choice;
}

/** A cutoff in words for the confirm dialog: `1d` → "1 day", `1w` → "1 week", `36h` → "36 hours". */
export function cutoffWords(cutoff: string): string {
	if (cutoff === "1d") return "1 day";
	if (cutoff === "1w") return "1 week";
	const n = Number.parseInt(cutoff, 10);
	const unit = cutoff.endsWith("h") ? "hour" : "day";
	return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

function freed(result: PurgeOlderResult): number {
	return "bytesBefore" in result
		? Math.max(0, result.bytesBefore - result.bytesAfter)
		: 0;
}

/** One line for a purge's results: "removed N recordings · freed X MB", and what failed or was skipped. */
export function purgeWords(answer: PurgeOlderAnswer): string {
	let recordings = 0;
	let bytes = 0;
	const failed: string[] = [];
	let skipped = 0;
	for (const result of answer.results) {
		if ("recordings" in result) {
			recordings += result.recordings;
			bytes += freed(result);
		} else if ("skipped" in result) skipped++;
		else failed.push(`${result.key}: ${result.error}`);
	}
	return [
		`removed ${recordings} recording${recordings === 1 ? "" : "s"} · freed ${sizeWords(bytes)}`,
		...(skipped ? [`${skipped} from a newer gbench skipped`] : []),
		...failed,
	].join(" · ");
}

/** How old the listing shown is (T127 round 2): when the page read it, and in its title how far a size may lag. */
export function listedAgeWords(readAt: number): {
	words: string;
	title: string;
} {
	const time = new Date(readAt).toLocaleTimeString("en-GB", { hour12: false });
	return {
		words: `read ${time}`,
		title:
			"the index reads the projects every 15 s; a size on disk is measured at most 30 s before",
	};
}
