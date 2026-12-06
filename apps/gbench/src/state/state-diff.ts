// How a channel changed between two checkpoints, as observed (graph-bench-state#D2, #D4): no reducer is shown.
import type { ChannelChangeKind } from "@graph-bench/contracts";
import { itemKeyOf, sameValue } from "./state-paths";

export interface ObservedChange {
	change: ChannelChangeKind;
	/** list changes: the key items are matched by, null when by index */
	keyedBy: string | null;
	/** items added at the end of a list */
	appended: unknown[];
}

function keysOf(list: unknown[], key: string | null): string[] {
	return list.map((item, index) =>
		key === null
			? String(index)
			: String((item as Record<string, unknown>)[key]),
	);
}

function listChange(before: unknown[], after: unknown[]): ObservedChange {
	const keyedBy = itemKeyOf(
		[...before, ...after].length ? (after.length ? after : before) : [],
	);
	const beforeKeys = keysOf(before, keyedBy);
	const afterKeys = keysOf(after, keyedBy);
	const prefixKept =
		before.length <= after.length &&
		before.every(
			(item, index) =>
				beforeKeys[index] === afterKeys[index] && sameValue(item, after[index]),
		);
	if (prefixKept)
		return {
			change: "items added",
			keyedBy,
			appended: after.slice(before.length),
		};
	return { change: "items changed", keyedBy, appended: [] };
}

/** The change from `before` to `after`; undefined when the value is the same. */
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
	return { change: "value replaced", keyedBy: null, appended: [] };
}

const plural = (count: number, word: string) =>
	`${count} ${word}${count === 1 ? "" : "s"}`;

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

/** A list's items added, removed and changed, matched by key or index. */
function listCountText(before: unknown[], after: unknown[]): string {
	const keyedBy = itemKeyOf(after.length ? after : before);
	const byKey = (list: unknown[]) =>
		new Map(keysOf(list, keyedBy).map((key, index) => [key, list[index]]));
	const prior = byKey(before);
	const now = byKey(after);
	const added = [...now.keys()].filter((key) => !prior.has(key)).length;
	const removed = [...prior.keys()].filter((key) => !now.has(key)).length;
	const changed = [...now].filter(
		([key, item]) => prior.has(key) && !sameValue(prior.get(key), item),
	).length;
	const counts = [
		[added, "added"],
		[removed, "removed"],
		[changed, "changed"],
	] as const;
	return counts
		.filter(([count]) => count > 0)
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
	if (Array.isArray(after) && (before == null || Array.isArray(before)))
		return listCountText(before ?? [], after) || "items changed";
	if (isRecord(after) && (before == null || isRecord(before))) {
		const prior = before ?? {};
		const keys = new Set([...Object.keys(prior), ...Object.keys(after)]);
		const changed = [...keys].filter(
			(key) => !sameValue(prior[key], after[key]),
		).length;
		return `${plural(changed, "key")} changed`;
	}
	return "value replaced";
}
