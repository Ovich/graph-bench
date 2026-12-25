// The stretch of time the Runs page shows: one of the words a person thinks in, or a from and a to. A word moves with the
// clock (today goes on taking runs, and is another day tomorrow); a from and a to stand. Local time, always.

export const RANGE_WORDS = [
	"last-hour",
	"today",
	"yesterday",
	"last-7-days",
	"everything",
] as const;
export type RangeWord = (typeof RANGE_WORDS)[number];

/** `from` and `to` as a person types them, local: `2026-12-24T14:00`. */
export type TimeRange = { when: RangeWord } | { from: string; to: string };

export const TODAY: TimeRange = { when: "today" };
/** What the page opens on, asked for nothing else: what was just run. */
export const LAST_HOUR: TimeRange = { when: "last-hour" };

/** What the bench is asked: a run belongs to it when it started from `from` on and before `to` (ISO). */
export interface RangeBounds {
	from: string;
	to: string;
}

const MINUTE = 60_000;
/** The last hour is an hour at least: it begins again this often, never at every tick. */
const HOUR_MOVES_EVERY = 5 * MINUTE;

/** Local midnight, `days` after the day of `at`: by the calendar, so a day of 23 or 25 hours is one day. */
export function midnightOf(at: Date, days = 0): Date {
	return new Date(at.getFullYear(), at.getMonth(), at.getDate() + days);
}

export function boundsOf(range: TimeRange, now: Date): RangeBounds {
	const between = (from: Date, to: Date): RangeBounds => ({
		from: from.toISOString(),
		to: to.toISOString(),
	});
	if (!("when" in range))
		return between(new Date(range.from), new Date(range.to));
	switch (range.when) {
		case "last-hour": {
			const began =
				Math.floor(now.getTime() / HOUR_MOVES_EVERY) * HOUR_MOVES_EVERY;
			return between(
				new Date(began - 60 * MINUTE),
				new Date(began + 60 * MINUTE),
			);
		}
		case "today":
			return between(midnightOf(now), midnightOf(now, 1));
		case "yesterday":
			return between(midnightOf(now, -1), midnightOf(now));
		case "last-7-days":
			return between(midnightOf(now, -6), midnightOf(now, 1));
		case "everything":
			return between(new Date(0), midnightOf(now, 1));
		default: {
			const unknown: never = range.when;
			throw new Error(`an unknown range: ${String(unknown)}`);
		}
	}
}

/** How long, in ms, until a range's bounds are others; none for one that stands. */
export function movesIn(range: TimeRange, now: Date): number | undefined {
	if (!("when" in range)) return undefined;
	if (range.when === "last-hour")
		return HOUR_MOVES_EVERY - (now.getTime() % HOUR_MOVES_EVERY);
	return midnightOf(now, 1).getTime() - now.getTime();
}

/** It goes on taking new runs. */
export const isGoingOn = (range: TimeRange): boolean =>
	"when" in range && range.when !== "yesterday";

export const isIn = (startedAt: string, bounds: RangeBounds): boolean => {
	const at = Date.parse(startedAt);
	return at >= Date.parse(bounds.from) && at < Date.parse(bounds.to);
};

/** More than one day of the calendar: a time alone would not say when. */
export const isOverDays = ({ from, to }: RangeBounds): boolean =>
	midnightOf(new Date(from)).getTime() !==
	midnightOf(new Date(Date.parse(to) - 1)).getTime();

const two = (n: number) => String(n).padStart(2, "0");
/** `2026-12-24T14:00`, local: what a date and time field holds. */
export const localMinuteOf = (at: Date): string =>
	`${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}`;

/** The whole day a moment is in: today goes on, any other stands. */
export function dayRangeOf(iso: string, now: Date): TimeRange {
	const at = new Date(iso);
	if (at.toDateString() === now.toDateString()) return TODAY;
	return {
		from: localMinuteOf(midnightOf(at)),
		to: localMinuteOf(midnightOf(at, 1)),
	};
}

// ---- in words

const WORDS: Record<RangeWord, string> = {
	"last-hour": "Last hour",
	today: "Today",
	yesterday: "Yesterday",
	"last-7-days": "Last 7 days",
	everything: "Everything",
};
export const rangeWordOf = (when: RangeWord): string => WORDS[when];

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** `24 Dec`, the year with it when it is not this one. */
export const dayWordsOf = (at: Date, now: Date): string =>
	`${at.getDate()} ${MONTHS[at.getMonth()]}${at.getFullYear() === now.getFullYear() ? "" : ` ${at.getFullYear()}`}`;

/** `Today`, `24 Dec`, `24 Dec 14:00 – 15:30`, `23 Dec 22:00 – 24 Dec 02:00`. */
export function rangeWordsOf(range: TimeRange, now: Date): string {
	if ("when" in range) return WORDS[range.when];
	const from = new Date(range.from);
	const to = new Date(range.to);
	const isMidnight = (at: Date) => at.getTime() === midnightOf(at).getTime();
	const timeOf = (at: Date) => `${two(at.getHours())}:${two(at.getMinutes())}`;
	const last = new Date(to.getTime() - 1);
	const first = dayWordsOf(from, now);
	const isOneDay = !isOverDays(boundsOf(range, now));
	if (isMidnight(from) && isMidnight(to))
		return isOneDay ? first : `${first} – ${dayWordsOf(last, now)}`;
	if (isOneDay)
		return `${first} ${timeOf(from)} – ${isMidnight(to) ? "24:00" : timeOf(to)}`;
	return `${first} ${timeOf(from)} – ${dayWordsOf(to, now)} ${timeOf(to)}`;
}

// ---- in the address

const MOMENT = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;

/** A moment of the address, a bare day its midnight; none for one no calendar has. */
function momentOf(typed: string | null): Date | undefined {
	if (!typed || !MOMENT.test(typed)) return undefined;
	const at = new Date(typed.includes("T") ? typed : `${typed}T00:00`);
	return Number.isNaN(at.getTime()) ? undefined : at;
}

/** A from and a to as a range; why it is none, said to the person who typed them. */
export function rangeOf(
	from: string,
	to: string,
): { range: TimeRange } | { problem: string } {
	const [begins, ends] = [momentOf(from), momentOf(to)];
	if (!begins || !ends) return { problem: "a date and a time in both" };
	if (begins >= ends) return { problem: "the end must be after the start" };
	return { range: { from: localMinuteOf(begins), to: localMinuteOf(ends) } };
}

export function rangeInAddress(range: TimeRange): Record<string, string> {
	return "when" in range
		? { when: range.when }
		: { from: range.from, to: range.to };
}

/** The range an address names; none when it names none that can be. */
export function rangeOfAddress(asked: URLSearchParams): TimeRange | undefined {
	const when = RANGE_WORDS.find((word) => word === asked.get("when"));
	if (when) return { when };
	const read = rangeOf(asked.get("from") ?? "", asked.get("to") ?? "");
	return "range" in read ? read.range : undefined;
}
