// Ids as a person can type them: their starts, as long as it takes to tell them apart.

/** The fewest characters an id is cut to. */
const LEAST = 8;

/** Each id cut to the shortest start, of all one length, that none of the others has; whole when that takes all of it. */
export function idsApart(ids: readonly string[]): string[] {
	const longest = Math.max(0, ...ids.map((id) => id.length));
	let length = LEAST;
	while (
		length < longest &&
		new Set(ids.map((id) => id.slice(0, length))).size < new Set(ids).size
	)
		length++;
	return ids.map((id) => id.slice(0, length));
}
