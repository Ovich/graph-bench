// What the person gives in their words, kept: dollars a day, and a day's extension. What may be spent is read by `reading/`.
import {
	BUDGET_EXTENSION_KEY,
	DAILY_BUDGET_KEY,
	type Records,
} from "../records";

/** Dollars a day, kept in the records: what stands where a checkout's file has none. */
export function setDailyBudget(
	{ meta }: Pick<Records, "meta">,
	dollars: number,
	ok: string,
	at: string,
): void {
	meta.set(DAILY_BUDGET_KEY, JSON.stringify({ dollars, ok, at }));
}

/** Today's extension, in place of any given before it today. */
export function setExtension(
	{ meta }: Pick<Records, "meta">,
	dollars: number,
	ok: string,
	at: string,
): void {
	meta.set(BUDGET_EXTENSION_KEY, JSON.stringify({ dollars, ok, at }));
}
