// What a write did to an item's value, said the way a cell has room for: each path it changed, as the value viewer names
// paths, with its new value; the whole value where nothing of the old one stayed.
import { briefOf } from "../lib/json-viewer";
import { wordDiff } from "../lib/text-change";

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

/** The value at a path, as `pathChangesOf` names them; undefined where there is none. */
export function valueAt(value: unknown, path: string): unknown {
	const steps = path.match(/[^.[\]]+/g) ?? [];
	let at: unknown = value;
	for (const step of steps) {
		if (at === null || typeof at !== "object") return undefined;
		at = (at as Record<string, unknown>)[step];
	}
	return at;
}

/** A value in a cell: `"likes hiking"`, `12`, `{tier: "gold", …}`. */
export const briefWords = (value: unknown): string => briefOf(value);

/** The words a text gained, as a cell has room for: `"…likes sailing…"`; the text itself when it only lost some. */
export function newWordsOf(old: string, now: string): string {
	const pieces = wordDiff(old, now);
	const came = pieces.flatMap((piece, at) =>
		piece.how === "came" && piece.text.trim() ? [at] : [],
	);
	const [first, last] = [came[0], came.at(-1)];
	if (first === undefined || last === undefined) return briefWords(now);
	const kept = (from: number, to: number) =>
		pieces
			.slice(from, to)
			.some((piece) => piece.how === "same" && piece.text.trim());
	const words = came
		.map((at) => pieces[at]?.text.trim())
		.join(" … ")
		.replace(/\s+/g, " ");
	const cut = briefWords(words).slice(1, -1);
	return `"${kept(0, first) ? "…" : ""}${cut}${kept(last + 1, pieces.length) ? "…" : ""}"`;
}

/** One path's change as a cell says it: the path, then what it is now (a text, the words it gained); a path gone says so. */
export function pathWords(change: PathChange): string {
	const now =
		change.how === "removed"
			? "removed"
			: typeof change.old === "string" && typeof change.now === "string"
				? newWordsOf(change.old, change.now)
				: briefWords(change.now);
	return change.path ? `${change.path} ${now}` : now;
}

/**
 * The paths an edit changed, those where `other` (the other side's value) differs first, each kept in its order
 * otherwise; with no other, as found.
 */
export function editedPaths(
	old: unknown,
	now: unknown,
	other?: { value: unknown },
): PathChange[] {
	const changes = pathChangesOf(old, now);
	if (!other) return changes;
	const differs = (change: PathChange) =>
		!isSame(valueAt(now, change.path), valueAt(other.value, change.path));
	return [
		...changes.filter(differs),
		...changes.filter((change) => !differs(change)),
	];
}

/** An added value's own paths, one level down, those where `other` differs first: what a cell shows of an add. */
export function addedPaths(
	value: unknown,
	other?: { value: unknown },
): PathChange[] {
	const fields =
		kindOf(value) === "object"
			? Object.entries(value as Record<string, unknown>).map(
					([key, now]): PathChange => ({ path: key, how: "added", now }),
				)
			: [{ path: "", how: "added" as const, now: value }];
	if (!other) return fields;
	const differs = (field: PathChange) =>
		!isSame(field.now, valueAt(other.value, field.path));
	return [
		...fields.filter(differs),
		...fields.filter((field) => !differs(field)),
	];
}
