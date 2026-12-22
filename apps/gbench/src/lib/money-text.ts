import { dollarsText } from "@graph-bench/contracts";

// Dollars as every verb prints them, and the page (cost-cache#D18, #D34).
export const moneyText = dollarsText;

/** `5`, `$5`, `2.50`: dollars, 0 or more; undefined for anything else. */
export function dollarsOf(typed: string): number | undefined {
	const figure = typed.trim().replace(/^\$/, "");
	if (!/^\d+(\.\d+)?$/.test(figure)) return undefined;
	return Number(figure);
}
