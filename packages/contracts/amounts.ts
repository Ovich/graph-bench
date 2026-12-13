// Dollars and shares as both sides write them (cost-cache#D18, #D32, findings#2.7).

/** Dollars: below $1 three significant digits (`$0.0123`), from $1 two decimals (`$12.30`); zero is `$0.00`. */
export function dollarsText(dollars: number): string {
	if (dollars === 0) return "$0.00";
	if (dollars < 1)
		return `$${dollars.toFixed(2 - Math.floor(Math.log10(dollars)))}`;
	return `$${dollars.toFixed(2)}`;
}

/** A share, 0 to 1, as a whole percent; `<1%` and `>99%` where rounding would say 0 or 100. */
export function shareText(share: number): string {
	if (share > 0 && share < 0.005) return "<1%";
	if (share < 1 && share >= 0.995) return ">99%";
	return `${Math.round(share * 100)}%`;
}
