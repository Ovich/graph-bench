// Dollars and shares as both sides write them (cost-cache#D18, #D32, findings#2.7).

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
