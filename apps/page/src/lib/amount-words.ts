// Money, tokens and shares as the page writes them (cost-cache#D18, #D32): "—" where a value is missing.

import { DOLLARS_FLOOR, dollarsText, shareText } from "@graph-bench/contracts";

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

export const CENT = 0.01;

/** What something not done yet would cost, told from the like of it: to the cent, `$0.02`, `less than $0.01`. */
export const estimateOf = (dollars: number): string =>
	dollars < CENT ? `less than ${budgetOf(CENT)}` : budgetOf(dollars);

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

/** Dollars in a dense place: under $0.0001 "< $0.0001", the exact amount kept for its tooltip; heads and budget lines keep `dollarsOf` (G4-D18). */
export function denseDollarsOf(dollars: number | null | undefined): {
	shown: string;
	exact?: string;
} {
	if (dollars === null || dollars === undefined || dollars === 0)
		return { shown: dollarsOf(dollars) };
	if (dollars < DOLLARS_FLOOR)
		return { shown: dollarsText(dollars), exact: dollarsOf(dollars) };
	return { shown: dollarsOf(dollars), exact: dollarsOf(dollars) };
}

const SMALL = "no one two three four five six seven eight nine ten".split(" ");

/** `one`, `ten`, `11`: a small count in a sentence. */
export const smallWordOf = (count: number): string =>
	SMALL[count] ?? String(count);

/** "1 call", "2 calls": a count and its noun, singular at one (experience-fixes#D16). */
export function countOf(
	count: number,
	singular: string,
	plural = `${singular}s`,
): string {
	return `${count.toLocaleString("en-US")} ${count === 1 ? singular : plural}`;
}

/** A sum spent, in cents; one under a cent is said so, never as none (F15). */
export const spentWords = (dollars: number): string =>
	dollars > 0 && dollars < 0.01 ? "< $0.01" : budgetOf(dollars);
