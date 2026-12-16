/** "1 call", "2 calls": a count and its noun, singular at one. */
export const plural = (count: number, noun: string): string =>
	`${count} ${noun}${count === 1 ? "" : "s"}`;

/** The first three of many, and how many more. */
export const firstOf = (said: string[]): string[] =>
	said.length > 4 ? [...said.slice(0, 3), `and ${said.length - 3} more`] : said;
