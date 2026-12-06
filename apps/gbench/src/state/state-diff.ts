// How a channel changed between two checkpoints, as observed (graph-bench-state#D2, #D4): no reducer is shown.
import type { ChannelChangeKind, ItemChange } from "@graph-bench/contracts";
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

function keyedItems(list: unknown[], key: string | null) {
	const steps = itemStepsOf(list, key);
	return new Map(list.map((item, index) => [steps[index] ?? "", item]));
}

/**
 * A list's or an object's changes item by item, keyed (graph-bench-field-fixes-2#D2, #D7): added, removed, changed;
 * undefined for a scalar.
 */
export function itemChanges(
	before: unknown,
	after: unknown,
): ItemChange[] | undefined {
	if (Array.isArray(after) && (before == null || Array.isArray(before))) {
		const prior = before ?? [];
		const key = occurrenceKeyOf([...prior, ...after]);
		return keyedDiff(keyedItems(prior, key), keyedItems(after, key));
	}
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
