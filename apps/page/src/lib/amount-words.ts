// Money, tokens and shares as the page writes them (cost-cache#D18, #D32): "—" where a value is missing.

export const MISSING = "—";

/** Dollars: below $1 three significant digits (`$0.0123`), from $1 two decimals (`$12.30`); zero is `$0.00`. */
export function dollarsOf(dollars: number | null | undefined): string {
	if (dollars === null || dollars === undefined) return MISSING;
	if (dollars === 0) return "$0.00";
	// The CLI's rule, digit for digit (D32): three significant digits with their trailing zeros, never an exponent.
	if (dollars < 1)
		return `$${dollars.toFixed(2 - Math.floor(Math.log10(dollars)))}`;
	return `$${dollars.toFixed(2)}`;
}

/** Tokens with thousands separators. */
export function tokensOf(tokens: number | null | undefined): string {
	if (tokens === null || tokens === undefined) return MISSING;
	return tokens.toLocaleString("en-US");
}

/** A share, 0 to 1, as a whole percent. */
export function percentOf(share: number | null | undefined): string {
	if (share === null || share === undefined) return MISSING;
	return `${Math.round(share * 100)}%`;
}

/** A sum of priced items: none counted is `$0.00`; items counted but none priced is "— (no call priced)" (D34). */
export function totalDollarsOf(
	total: number | null | undefined,
	counted: number,
): string {
	if (counted === 0) return dollarsOf(0);
	if (total === null || total === undefined)
		return `${MISSING} (no call priced)`;
	return dollarsOf(total);
}

/** A missing cost's why, as the CLI says it (cost-cache#D32): `no price`, `no price: model not in state`. */
export function noPriceWordsOf(why: string | undefined): string {
	return !why || why === "no price" ? "no price" : `no price: ${why}`;
}
