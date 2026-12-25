/** As much of an id as is said, where no other begins so. */
const ID_SAID = 8;

/** An id, a thread's say, as short as tells it from the others, `…` where it is cut: a server's ids begin with the time, the
 * same for a minute. */
export function idSaidOf(id: string, among: readonly string[] = []): string {
	let length = ID_SAID;
	while (
		length < id.length &&
		among.some((other) => other !== id && other.startsWith(id.slice(0, length)))
	)
		length++;
	return id.length <= length + 1 ? id : `${id.slice(0, length)}…`;
}
