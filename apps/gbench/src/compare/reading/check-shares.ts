// A share a check gave, as its why begins with it.
/** A share as a check's why begins with it: `8 of 11 right`. */
export const shareWords = (right: number, of: number) =>
	`${right} of ${of} right`;

/** How many were right, of how many, where a check gave a share. */
export function shareOf(why = ""): { right: number; of: number } | undefined {
	const [, right, of] = /^(\d+) of (\d+) right\b/.exec(why) ?? [];
	return right && of ? { right: Number(right), of: Number(of) } : undefined;
}
