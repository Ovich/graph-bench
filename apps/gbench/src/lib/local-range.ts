// A stretch of local time as an address names it: `@today`, `@yesterday`, `@2026-12-24T14:00..15:30`.
import { localTimeText } from "./local-time";

export const bareAddressOf = (typed: string) =>
	typed.replace(/^gbench:\/\/[^/]+\//, "");
export const isRangeAddress = (typed = ""): boolean =>
	/^@(today|yesterday|\d)/.test(bareAddressOf(typed));

/** ISO, `to` not in it; the local day it is of. */
export interface LocalRange {
	day: string;
	from: string;
	to: string;
}

/** The local day, or the part of it, an address names; undefined for one there is none of. */
export function localRangeOf(typed: string): LocalRange | undefined {
	const [, day = "", from = "00:00", to = "24:00"] =
		/^@(today|yesterday|\d{4}-\d\d-\d\d)(?:T(\d\d:\d\d)\.\.(\d\d:\d\d))?$/.exec(
			bareAddressOf(typed),
		) ?? [];
	const date = new Date();
	if (day === "yesterday") date.setDate(date.getDate() - 1);
	const said = /^\d/.test(day)
		? day
		: localTimeText(date.toISOString()).slice(0, 10);
	const at = (hour: string) => new Date(`${said}T${hour}`);
	// a 31st of June would be read as July's first
	const isDay = localTimeText(`${said}T00:00`).startsWith(said);
	return day && isDay && at(from) < at(to)
		? { day: said, from: at(from).toISOString(), to: at(to).toISOString() }
		: undefined;
}

/** Whether a moment is in a range; in none, always. */
export const isWithin = (
	range: Pick<LocalRange, "from" | "to"> | undefined,
	at: string,
): boolean => !range || (at >= range.from && at < range.to);
