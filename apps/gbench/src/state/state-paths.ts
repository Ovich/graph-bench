// A state path (graph-bench-state#D6, #D18): `channel.field[id=<v>].field[<n>]`, read against a state's values.

/** One step of a path: a field, a list item by its key field, or a list item by index. */
type PathStep =
	| { field: string }
	| { keyField: string; keyValue: string }
	| { index: number };

/** The fields a list item is keyed by, in order of preference (graph-bench-state#D4). */
export const ITEM_KEY_FIELDS = ["id", "key", "uuid", "seq"] as const;

function pathStepsOf(path: string): PathStep[] {
	const steps: PathStep[] = [];
	for (const match of path.matchAll(
		/([^.[\]]+)|\[([^\]=]+)=([^\]]*)\]|\[(\d+)\]/g,
	)) {
		if (match[1] !== undefined) steps.push({ field: match[1] });
		else if (match[2] !== undefined)
			steps.push({ keyField: match[2], keyValue: match[3] ?? "" });
		else steps.push({ index: Number(match[4]) });
	}
	return steps;
}

function stepInto(value: unknown, step: PathStep): unknown {
	if ("field" in step)
		return value && typeof value === "object" && !Array.isArray(value)
			? (value as Record<string, unknown>)[step.field]
			: undefined;
	if (!Array.isArray(value)) return undefined;
	if ("index" in step) return value[step.index];
	// a repeated key's later occurrence: `[id=r1#2]` (graph-bench-field-fixes-2#D7)
	const [, keyValue = step.keyValue, occurrence = "1"] =
		/^(.*)#(\d+)$/.exec(step.keyValue) ?? [];
	return value.filter(
		(item) =>
			item &&
			typeof item === "object" &&
			String((item as Record<string, unknown>)[step.keyField]) === keyValue,
	)[Number(occurrence) - 1];
}

/** The value at a path, undefined when the state does not hold it. */
export function valueAt(values: unknown, path: string): unknown {
	return pathStepsOf(path).reduce<unknown>(stepInto, values);
}

/** The key field every item of a list has, unique across them, or null (then diffed by index, said so). */
export function itemKeyOf(list: unknown[]): string | null {
	for (const field of ITEM_KEY_FIELDS) {
		const keys = list.map((item) =>
			item && typeof item === "object"
				? (item as Record<string, unknown>)[field]
				: undefined,
		);
		if (
			list.length > 0 &&
			keys.every((key) => typeof key === "string" || typeof key === "number") &&
			new Set(keys).size === keys.length
		)
			return field;
	}
	return null;
}

/** A list item's path step: `[id=<v>]` when keyed, else `[<n>]`. */
export function itemStepText(
	item: unknown,
	index: number,
	key: string | null,
): string {
	return key === null
		? `[${index}]`
		: `[${key}=${String((item as Record<string, unknown>)[key])}]`;
}

export function joinPath(base: string, field: string): string {
	return base ? `${base}.${field}` : field;
}

/** Two recorded values that read the same as JSON, the order of an object's keys included: left at the first difference. */
export function sameValue(left: unknown, right: unknown): boolean {
	if (left === right) return true;
	if (!left || !right || typeof left !== "object" || typeof right !== "object")
		return JSON.stringify(left) === JSON.stringify(right);
	if (Array.isArray(left) !== Array.isArray(right)) return false;
	const own = Object.keys(left);
	const other = Object.keys(right);
	return (
		own.length === other.length &&
		own.every(
			(key, at) =>
				key === other[at] && sameValue(left[key as never], right[key as never]),
		)
	);
}
