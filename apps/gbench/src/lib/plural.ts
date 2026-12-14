/** "1 call", "2 calls": a count and its noun, singular at one. */
export const plural = (count: number, noun: string): string =>
	`${count} ${noun}${count === 1 ? "" : "s"}`;

/** What a line names of many. */
export const FEW = 3;
export const few = (names: readonly string[]): string =>
	names.length > FEW
		? `${names.slice(0, FEW).join(", ")} and ${names.length - FEW} more`
		: names.join(", ");
