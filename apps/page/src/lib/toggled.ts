/** The set without `each` if it holds it, with it if it does not: a chip pressed, a fold opened. */
export function toggled<T>(held: ReadonlySet<T>, each: T): ReadonlySet<T> {
	const next = new Set(held);
	if (!next.delete(each)) next.add(each);
	return next;
}
