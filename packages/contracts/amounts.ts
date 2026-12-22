// Dollars and shares as both sides write them (cost-cache#D18, #D32, findings#2.7).
import type { ProjectSpending, TryStatus } from "./index";

/** Dollars, the same on the page and in the CLI: from $1 two decimals (`$12.30`), below it two figures that count (`$0.012`). */
export function dollarsText(dollars: number): string {
	// T15: two significant figures down to a hundredth of a cent, never `$0.00000040`
	if (dollars > 0 && dollars < 0.0001) return "< $0.0001";
	const figures =
		dollars > 0 && dollars < 1 ? 1 - Math.floor(Math.log10(dollars)) : 2;
	return `$${dollars.toFixed(Math.max(2, figures))}`;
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

/** What became of the spend on a purge, the budget line's words on the page and in the CLI alike (final-walk, v4). */
export function spendKeptWordsOf(
	spending: Pick<ProjectSpending, "countedFrom">,
): string {
	return spending.countedFrom
		? "counted from $0 since purge --all"
		: "kept after purges";
}
