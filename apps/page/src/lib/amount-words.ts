// Money, tokens and shares as the page writes them (cost-cache#D18, #D32): "—" where a value is missing.

import { dollarsText, shareText } from "@graph-bench/contracts";

export const MISSING = "—";

/** Dollars: below $1 three significant digits (`$0.0123`), from $1 two decimals (`$12.30`); zero is `$0.00`. */
export function dollarsOf(dollars: number | null | undefined): string {
	if (dollars === null || dollars === undefined) return MISSING;
	return dollarsText(dollars);
}

/** What was spent, for a head: four decimals at most, for nobody decides on a millionth of a dollar. */
export function spentOf(dollars: number): string {
	if (dollars <= 0 || dollars >= 0.1) return dollarsOf(dollars);
	return dollars < 0.0001 ? "< $0.0001" : `$${Number(dollars.toFixed(4))}`;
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
