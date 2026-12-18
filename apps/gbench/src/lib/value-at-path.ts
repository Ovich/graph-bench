/** The value at a dotted path (`configurable.profile`) in a value; undefined where any step is missing. */
export function valueAtPath(value: unknown, path: string): unknown {
	let at: unknown = value;
	for (const key of path.split(".")) {
		if (typeof at !== "object" || at === null) return undefined;
		at = (at as Record<string, unknown>)[key];
	}
	return at;
}
