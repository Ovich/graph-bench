// Dollars and shares as both sides write them (cost-cache#D18, #D32, findings#2.7).
import type { TryStatus } from "./index";

/** The smallest amount written as digits, a hundredth of a cent; below it `< $0.0001` (T15, experience-fixes#D16). */
export const DOLLARS_FLOOR = 0.0001;

/** Dollars, the same on the page and in the CLI: from $1 two decimals (`$12.30`), below it two figures that count (`$0.012`). */
export function dollarsText(dollars: number): string {
	// T15: two significant figures down to a hundredth of a cent, never `$0.00000040`
	if (dollars > 0 && dollars < DOLLARS_FLOOR) return `< $${DOLLARS_FLOOR}`;
	const figures =
		dollars > 0 && dollars < 1 ? 1 - Math.floor(Math.log10(dollars)) : 2;
	return `$${dollars.toFixed(Math.max(2, figures))}`;
}

const COLUMN_DECIMALS_MIN = 2;
/** The finest `dollarsText` writes above its floor (`$0.00015`): a column never says more than the CLI (V3-10). */
const COLUMN_DECIMALS_MAX = 5;

/** A column's decimals, so its points line up: three digits of its largest amount, at least four under a dollar. */
export function columnDecimalsOf(
	amounts: (number | null | undefined)[],
): number {
	const largest = Math.max(0, ...amounts.map((amount) => amount ?? 0));
	if (largest === 0 || largest >= 10) return COLUMN_DECIMALS_MIN;
	if (largest >= 1) return 3;
	return Math.min(
		COLUMN_DECIMALS_MAX,
		Math.max(4, 2 - Math.floor(Math.log10(largest))),
	);
}

/** An amount down a column at its `decimals`; under the floor `< $0.0001` as the CLI says it, never `$0.000014` (V3-10). */
export function columnDollarsText(dollars: number, decimals: number): string {
	if (dollars === 0) return "$0";
	if (dollars > 0 && dollars < DOLLARS_FLOOR) return dollarsText(dollars);
	const smallest = 1 / 10 ** decimals;
	return dollars > 0 && dollars < smallest / 2
		? `< $${smallest.toFixed(decimals)}`
		: `$${dollars.toFixed(decimals)}`;
}

/** A share, 0 to 1, as a whole percent; `<1%` and `>99%` where rounding would say 0 or 100. */
export function shareText(share: number): string {
	if (share > 0 && share < 0.005) return "<1%";
	if (share < 1 && share >= 0.995) return ">99%";
	return `${Math.round(share * 100)}%`;
}

/** A lab try's cost as every view says it (V4-4): a send billed but never answered is counted at the estimate it was sent
 * with, said so, as the budget counts it; a failure never billed has no cost. `money` is the view's own dollars. */
export function tryCostWordsOf(
	held: { status: TryStatus; cost?: number | null; estimated?: boolean },
	money: (dollars: number) => string = dollarsText,
): string {
	if (held.cost === null || held.cost === undefined)
		return held.status === "failed" ? "no cost" : "cost —";
	return held.estimated
		? `about ${money(held.cost)}, by estimate`
		: money(held.cost);
}

/** `5 h 12 min`, `12 min`, `less than a minute`: how long until the budget starts again, on the page and in the CLI alike. */
export function untilText(iso: string, now: number): string {
	const minutes = Math.floor((Date.parse(iso) - now) / 60_000);
	if (minutes < 1) return "less than a minute";
	const hours = Math.floor(minutes / 60);
	return `${hours ? `${hours} h ` : ""}${minutes % 60} min`;
}
