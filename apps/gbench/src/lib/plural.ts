/** "1 call", "2 calls": a count and its noun, singular at one. */
export const plural = (count: number, noun: string): string =>
	`${count} ${noun}${count === 1 ? "" : "s"}`;
