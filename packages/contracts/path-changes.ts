// Where two values differ, path by path: what a write did to an item of the store, and a run to a channel of its state.

export interface PathChange {
	/** `prefs.theme`, `tags[2]`; empty for the value as a whole. */
	path: string;
	how: "added" | "removed" | "changed";
	old?: unknown;
	now?: unknown;
}

const childPath = (path: string, key: string | number) =>
	typeof key === "number" ? `${path}[${key}]` : path ? `${path}.${key}` : key;

const kindOf = (value: unknown) =>
	Array.isArray(value)
		? "array"
		: value !== null && typeof value === "object"
			? "object"
			: "leaf";

/** Two values alike, keys in any order. */
export function isSame(left: unknown, right: unknown): boolean {
	if (left === right) return true;
	const kind = kindOf(left);
	if (kind !== kindOf(right) || kind === "leaf") return false;
	if (kind === "array") {
		const [one, other] = [left as unknown[], right as unknown[]];
		return (
			one.length === other.length &&
			one.every((item, at) => isSame(item, other[at]))
		);
	}
	const [one, other] = [
		left as Record<string, unknown>,
		right as Record<string, unknown>,
	];
	const keys = Object.keys(one);
	return (
		keys.length === Object.keys(other).length &&
		keys.every((key) => key in other && isSame(one[key], other[key]))
	);
}

/** Every path where `now` differs from `old`, leaves first found first; `undefined` is absent. */
export function pathChangesOf(
	old: unknown,
	now: unknown,
	path = "",
): PathChange[] {
	if (old === undefined && now === undefined) return [];
	if (old === undefined) return [{ path, how: "added", now }];
	if (now === undefined) return [{ path, how: "removed", old }];
	if (isSame(old, now)) return [];
	const kind = kindOf(old);
	if (kind !== kindOf(now) || kind === "leaf")
		return [{ path, how: "changed", old, now }];
	const before = old as Record<string | number, unknown>;
	const after = now as Record<string | number, unknown>;
	const keys: (string | number)[] =
		kind === "array"
			? [
					...Array(
						Math.max((old as unknown[]).length, (now as unknown[]).length),
					).keys(),
				]
			: [...new Set([...Object.keys(before), ...Object.keys(after)])];
	return keys.flatMap((key) =>
		pathChangesOf(before[key], after[key], childPath(path, key)),
	);
}
