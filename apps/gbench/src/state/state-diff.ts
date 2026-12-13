// How a channel changed between two checkpoints, as observed (graph-bench-state#D2, #D4): no reducer is shown.
import type {
	ChannelChangeKind,
	DiffShape,
	ItemChange,
	KeyedRow,
	TextSegment,
} from "@graph-bench/contracts";
import { ITEM_KEY_FIELDS, sameValue } from "./state-paths";

export interface ObservedChange {
	change: ChannelChangeKind;
	/** list changes: the key items are matched by, null when by index */
	keyedBy: string | null;
	/** items added at the end of a list */
	appended: unknown[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

/** The key field every item of a list has, repeats allowed (graph-bench-field-fixes-2#D7); null: by index. */
export function occurrenceKeyOf(list: unknown[]): string | null {
	if (!list.length) return null;
	return (
		ITEM_KEY_FIELDS.find((field) =>
			list.every((item) => {
				const key = isRecord(item) ? item[field] : undefined;
				return typeof key === "string" || typeof key === "number";
			}),
		) ?? null
	);
}

/**
 * Each item's path step: `[id=r1]`, a repeated id's later occurrences `[id=r1#2]` (graph-bench-field-fixes-2#D7),
 * `[<n>]` when the list has no key.
 */
export function itemStepsOf(list: unknown[], key: string | null): string[] {
	const seen = new Map<string, number>();
	return list.map((item, index) => {
		if (key === null) return `[${index}]`;
		const value = String((item as Record<string, unknown>)[key]);
		const occurrence = (seen.get(value) ?? 0) + 1;
		seen.set(value, occurrence);
		return `[${key}=${value}${occurrence > 1 ? `#${occurrence}` : ""}]`;
	});
}

/**
 * A list's or an object's changes item by item, keyed (graph-bench-field-fixes-2#D2, #D7): added, removed, changed;
 * undefined for a scalar.
 */
export function itemChanges(
	before: unknown,
	after: unknown,
): ItemChange[] | undefined {
	if (Array.isArray(after) && (before == null || Array.isArray(before)))
		return matchedItems(before ?? [], after).map(
			(item): ItemChange => ({
				step: item.step,
				how: item.how,
				value: item.how === "removed" ? item.old : item.new,
			}),
		);
	if (isRecord(after) && (before == null || isRecord(before))) {
		const asSteps = (record: Record<string, unknown>) =>
			new Map(
				Object.entries(record).map(([field, value]) => [`.${field}`, value]),
			);
		return keyedDiff(asSteps(before ?? {}), asSteps(after));
	}
	return undefined;
}

function keyedDiff(
	prior: Map<string, unknown>,
	now: Map<string, unknown>,
): ItemChange[] {
	return [
		...[...prior]
			.filter(([step]) => !now.has(step))
			.map(([step, value]): ItemChange => ({ step, how: "removed", value })),
		...[...now].flatMap(([step, value]): ItemChange[] =>
			!prior.has(step)
				? [{ step, how: "added", value }]
				: sameValue(prior.get(step), value)
					? []
					: [{ step, how: "changed", value }],
		),
	];
}

function listChange(before: unknown[], after: unknown[]): ObservedChange {
	const keyedBy = occurrenceKeyOf([...before, ...after]);
	const prefixKept =
		before.length <= after.length &&
		before.every((item, index) => sameValue(item, after[index]));
	if (prefixKept)
		return {
			change: "items added",
			keyedBy,
			appended: after.slice(before.length),
		};
	return { change: "items changed", keyedBy, appended: [] };
}

/** The change from `before` to `after`; undefined when the value is the same. "value replaced" is a scalar's alone. */
export function observedChange(
	before: unknown,
	after: unknown,
): ObservedChange | undefined {
	if (sameValue(before, after)) return undefined;
	if (before === undefined || before === null)
		return {
			change: "set",
			keyedBy: null,
			appended: Array.isArray(after) ? after : [],
		};
	if (Array.isArray(before) && Array.isArray(after))
		return listChange(before, after);
	if (isRecord(before) && isRecord(after))
		return { change: "keys changed", keyedBy: null, appended: [] };
	return { change: "value replaced", keyedBy: null, appended: [] };
}

const plural = (count: number, word: string) =>
	`${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * Item changes counted (graph-bench-field-fixes-2#D9): `2 items changed` when of one kind, else each kind given
 * (`3 items added, 1 changed`); an object's as keys.
 */
export function itemCountText(
	changes: ItemChange[],
	unit: "item" | "key",
): string {
	const counts = (["added", "removed", "changed"] as const)
		.map(
			(how) =>
				[changes.filter((each) => each.how === how).length, how] as const,
		)
		.filter(([count]) => count > 0);
	if (unit === "key") return `${plural(changes.length, "key")} changed`;
	return counts
		.map(([count, how], index) =>
			index === 0 ? `${plural(count, "item")} ${how}` : `${count} ${how}`,
		)
		.join(", ");
}

/**
 * How much a channel changed over a run, by its observed diff (graph-bench-field-fixes#D12): a list's items added,
 * removed or changed, an object's keys changed, a scalar's value replaced, a channel removed; undefined when the same.
 */
export function countedChange(
	before: unknown,
	after: unknown,
): string | undefined {
	if (sameValue(before, after)) return undefined;
	if (after === undefined) return "removed";
	const changes = itemChanges(before, after);
	if (!changes) return "value replaced";
	if (Array.isArray(after))
		return itemCountText(changes, "item") || "items changed";
	return itemCountText(changes, "key");
}

/** `items changed: 1 item removed`, or `items changed` alone when the items are the same and only their order moved. */
export function itemsChangedWords(before: unknown, after: unknown): string {
	const counted = countedChange(before, after);
	return !counted || counted === "items changed"
		? "items changed"
		: `items changed: ${counted}`;
}

/** A string read as text, diffed by sentence (graph-bench-large-state#D2): over this many characters, or with a newline. */
const LONG_TEXT_CHARS = 200;
/** Sentence pairs past which the text diff gives the whole text removed and added, unaligned. */
const TEXT_DIFF_CELLS_MAX = 4_000_000;

const isLongText = (value: unknown): value is string =>
	typeof value === "string" &&
	(value.length > LONG_TEXT_CHARS || value.includes("\n"));

function sentencesOf(text: string): string[] {
	return text.match(/[^.!?\n]+(?:[.!?]+|\n|$)\s*|\n/g) ?? [];
}

function joinedSegments(parts: TextSegment[]): TextSegment[] {
	const joined: TextSegment[] = [];
	for (const part of parts) {
		const last = joined.at(-1);
		if (last && last.how === part.how) last.text += part.text;
		else if (part.text) joined.push({ ...part });
	}
	return joined;
}

/** A sentence-level diff by longest common subsequence: kept, removed and added runs, in reading order. */
export function sentenceDiff(before: string, after: string): TextSegment[] {
	const old = sentencesOf(before);
	const now = sentencesOf(after);
	if (old.length * now.length > TEXT_DIFF_CELLS_MAX)
		return joinedSegments([
			{ how: "removed", text: before },
			{ how: "added", text: after },
		]);
	const width = now.length + 1;
	// common[i * width + j]: the longest common run of old[i..] and now[j..]
	const common = new Int32Array((old.length + 1) * width);
	const at = (i: number, j: number) => common[i * width + j] ?? 0;
	for (let i = old.length - 1; i >= 0; i--)
		for (let j = now.length - 1; j >= 0; j--)
			common[i * width + j] =
				old[i] === now[j]
					? at(i + 1, j + 1) + 1
					: Math.max(at(i + 1, j), at(i, j + 1));
	const parts: TextSegment[] = [];
	let i = 0;
	let j = 0;
	while (i < old.length || j < now.length) {
		if (i < old.length && j < now.length && old[i] === now[j]) {
			parts.push({ how: "same", text: old[i] ?? "" });
			i++;
			j++;
		} else if (
			j < now.length &&
			(i >= old.length || at(i, j + 1) >= at(i + 1, j))
		)
			parts.push({ how: "added", text: now[j++] ?? "" });
		else parts.push({ how: "removed", text: old[i++] ?? "" });
	}
	return joinedSegments(parts);
}

/** The key field most items of a list carry (graph-bench-large-state#D2); null: every item matched by value. */
function mostlyKeyedBy(list: unknown[]): string | null {
	if (!list.length) return null;
	return (
		ITEM_KEY_FIELDS.find(
			(field) =>
				list.filter((item) => {
					const key = isRecord(item) ? item[field] : undefined;
					return typeof key === "string" || typeof key === "number";
				}).length *
					2 >
				list.length,
		) ?? null
	);
}

/** One item of a list matched across a change: `old` or `new` is absent for an item removed or added. */
interface MatchedItem {
	/** `[id=r1]` for an item carrying the list's key; else `[<n>]`, its place in the new list (added) or the old (removed). */
	step: string;
	/** Matched by its key; else by value. */
	keyed: boolean;
	how: "added" | "removed" | "changed";
	old: unknown;
	new: unknown;
}

/**
 * A list's items matched across a change, the one reading its item changes, its count and its diff all take: items
 * carrying the list's key by it (repeats `#2`), the others by value (redesign#D22). A list only reordered matches
 * all its items: no change.
 */
function matchedItems(before: unknown[], after: unknown[]): MatchedItem[] {
	const key = mostlyKeyedBy([...before, ...after]);
	const carries = (item: unknown) =>
		key !== null &&
		isRecord(item) &&
		(typeof item[key] === "string" || typeof item[key] === "number");
	const keyedOf = (list: unknown[]) => {
		const keyed = list.filter(carries);
		const steps = itemStepsOf(keyed, key);
		return new Map(keyed.map((item, index) => [steps[index] ?? "", item]));
	};
	const prior = keyedOf(before);
	const now = keyedOf(after);
	const matched: MatchedItem[] = [
		...[...prior]
			.filter(([step]) => !now.has(step))
			.map(
				([step, old]): MatchedItem => ({
					step,
					keyed: true,
					how: "removed",
					old,
					new: undefined,
				}),
			),
		...[...now].flatMap(([step, item]): MatchedItem[] =>
			!prior.has(step)
				? [{ step, keyed: true, how: "added", old: undefined, new: item }]
				: sameValue(prior.get(step), item)
					? []
					: [
							{
								step,
								keyed: true,
								how: "changed",
								old: prior.get(step),
								new: item,
							},
						],
		),
	];
	const left = before.flatMap((item, index) =>
		carries(item) ? [] : [{ item, index }],
	);
	after.forEach((item, index) => {
		if (carries(item)) return;
		const at = left.findIndex((each) => sameValue(each.item, item));
		if (at >= 0) left.splice(at, 1);
		else
			matched.push({
				step: `[${index}]`,
				keyed: false,
				how: "added",
				old: undefined,
				new: item,
			});
	});
	for (const { item, index } of left)
		matched.push({
			step: `[${index}]`,
			keyed: false,
			how: "removed",
			old: item,
			new: undefined,
		});
	return matched;
}

/** A list's rows for the diff: `matchedItems`, an unkeyed item with no key. */
const keyedRowsOf = (before: unknown[], after: unknown[]): KeyedRow[] =>
	matchedItems(before, after).map((item) => ({
		key: item.keyed ? item.step : null,
		how: item.how,
		old: item.old,
		new: item.new,
	}));

/** A change's shape, from its values alone (graph-bench-large-state#D2). */
export function diffShapeOf(before: unknown, after: unknown): DiffShape {
	if (Array.isArray(after) && (before == null || Array.isArray(before))) {
		const prior = before ?? [];
		const keyedBy = mostlyKeyedBy([...prior, ...after]);
		const rows = keyedRowsOf(prior, after);
		if (rows.length && rows.every((row) => row.how === "added"))
			return { shape: "appended", items: rows.map((row) => row.new) };
		// no item added, removed or changed (a list set empty, or only reordered): the values themselves are the change
		if (rows.length === 0) return { shape: "scalar", old: before, new: after };
		return { shape: "keyed", keyedBy, rows };
	}
	if (isLongText(before) || isLongText(after))
		if (
			typeof after === "string" &&
			(before == null || typeof before === "string")
		)
			return { shape: "text", segments: sentenceDiff(before ?? "", after) };
	if (isRecord(after) && (before == null || isRecord(before))) {
		const prior = before ?? {};
		return {
			shape: "keys",
			keys: (itemChanges(prior, after) ?? []).map((change) => {
				const key = change.step.slice(1);
				return {
					key,
					how: change.how,
					old: prior[key],
					new: after[key],
				};
			}),
		};
	}
	return { shape: "scalar", old: before, new: after };
}

const jsonLength = (value: unknown) => JSON.stringify(value ?? null).length;

/** Characters of JSON a change touched (graph-bench-large-state#D1): the order within a tier. */
export function changeSizeOf(shape: DiffShape): number {
	switch (shape.shape) {
		case "appended":
			return jsonLength(shape.items);
		case "keyed":
			return shape.rows.reduce(
				(sum, row) => sum + jsonLength(row.new ?? row.old),
				0,
			);
		case "text":
			return shape.segments
				.filter((segment) => segment.how !== "same")
				.reduce((sum, segment) => sum + segment.text.length, 0);
		case "keys":
			return shape.keys.reduce(
				(sum, key) => sum + jsonLength(key.new ?? key.old),
				0,
			);
		case "scalar":
			return jsonLength(shape.new);
	}
}
