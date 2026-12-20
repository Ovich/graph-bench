// Money, tokens and shares as the page writes them (cost-cache#D18, #D32): "—" where a value is missing.

import { dollarsText, shareText } from "@graph-bench/contracts";

export const MISSING = "—";

/** Dollars, by the one rule of the page and the CLI: from $1 two decimals, below it two figures (`$0.012`). */
export function dollarsOf(dollars: number | null | undefined): string {
	if (dollars === null || dollars === undefined) return MISSING;
	return dollarsText(dollars);
}

/** A budget or a cap, always two decimals (`$0.50`, `$0.05`, `$20.00`): a limit the person set, never a spend (GP1, GUI-12). */
export function budgetOf(dollars: number | null | undefined): string {
	if (dollars === null || dollars === undefined) return MISSING;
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
	return shareText(share);
}

/** The smallest amount a dense place (a table row, the strip) writes as digits; below it "< $0.0001" (experience-fixes#D16). */
const DENSE_FLOOR_DOLLARS = 0.0001;

/** Dollars in a dense place: under $0.0001 "< $0.0001", the exact amount kept for its tooltip; heads and budget lines keep `dollarsOf` (G4-D18). */
export function denseDollarsOf(dollars: number | null | undefined): {
	shown: string;
	exact?: string;
} {
	if (dollars === null || dollars === undefined || dollars === 0)
		return { shown: dollarsOf(dollars) };
	if (dollars < DENSE_FLOOR_DOLLARS)
		return { shown: `< $${DENSE_FLOOR_DOLLARS}`, exact: dollarsOf(dollars) };
	return { shown: dollarsOf(dollars), exact: dollarsOf(dollars) };
}

/** "1 call", "2 calls": a count and its noun, singular at one (experience-fixes#D16). */
export function countOf(
	count: number,
	singular: string,
	plural = `${singular}s`,
): string {
	return `${count} ${count === 1 ? singular : plural}`;
}
