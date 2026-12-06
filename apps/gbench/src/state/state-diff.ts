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
