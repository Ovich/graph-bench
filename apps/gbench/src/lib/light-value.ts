// A value as one line of a list shows it: a range answers hundreds of runs at once, and the pane reads the whole.

/** The characters of text a line's value keeps at most, over all its strings, when not said. */
const LINE_CHARS = 160;

/**
 * The value with its text past `chars` cut with `…`. What a line counts is kept: every item of a list and every key
 * of an object, down to the items' own keys; deeper lists and objects past the cut are empty.
 */
export function lightOf<Value>(value: Value, chars = LINE_CHARS): Value {
	let left = chars;
	const cut = (each: unknown, depth: number): unknown => {
		if (typeof each === "string") {
			const kept = each.length > left ? `${each.slice(0, left)}…` : each;
			left = Math.max(0, left - each.length);
			return kept;
		}
		if (!each || typeof each !== "object") return each;
		if (left === 0 && depth > 1) return Array.isArray(each) ? [] : {};
		return Array.isArray(each)
			? each.map((item) => cut(item, depth + 1))
			: Object.fromEntries(
					Object.entries(each).map(([key, item]) => [
						key,
						cut(item, depth + 1),
					]),
				);
	};
	return cut(value, 0) as Value;
}
