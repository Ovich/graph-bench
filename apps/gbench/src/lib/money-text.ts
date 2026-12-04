// Dollars as every verb prints them (cost-cache#D18, #D34): below $1 three significant digits (`$0.0123`), from $1
// two decimals (`$12.30`), zero `$0.00`.
export function moneyText(dollars: number): string {
	if (dollars === 0) return "$0.00";
	if (dollars < 1)
		return `$${dollars.toFixed(2 - Math.floor(Math.log10(dollars)))}`;
	return `$${dollars.toFixed(2)}`;
}

/** A share, 0 to 1, as a whole percent. */
export function percentText(share: number): string {
	return `${Math.round(share * 100)}%`;
}

/** A missing cost and its why (cost-cache §6, US4): `no price`, `no price: model not in state`. */
export function noPriceText(why: string | undefined): string {
	return !why || why === "no price" ? "no price" : `no price: ${why}`;
}
