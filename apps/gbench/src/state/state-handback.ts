// A subgraph's list writes counted once, at their origin (field-017#D14, #D15): the subgraph starts holding items its
// parent already listed, and its node's return hands the items it wrote back to the parent. Neither is a write of the log.
import { sameValue } from "./state-paths";

const itemsOf = (value: unknown): unknown[] =>
	Array.isArray(value) ? value : [];

/** The items a list gained: those of `after` its `before` lacks, each matched once; none for a non-list. */
export function addedItemsOf(before: unknown, after: unknown): unknown[] {
	if (!Array.isArray(after)) return [];
	const remaining = [...itemsOf(before)];
	return after.filter((item) => {
		const at = remaining.findIndex((held) => sameValue(held, item));
		if (at === -1) return true;
		remaining.splice(at, 1);
		return false;
	});
}

/** Whether every item is held by one of the parent's lists: a subgraph's start copying what its parent listed. */
export function allHeldBy(items: unknown[], parentLists: unknown[]): boolean {
	return (
		items.length > 0 &&
		items.every((item) =>
			parentLists.some((list) =>
				itemsOf(list).some((held) => sameValue(held, item)),
			),
		)
	);
}

/** The items subgraphs wrote in a run, each with the node that wrote it, matched once as the parent hands them back. */
export class SubgraphWrittenItems {
	private readonly written: Array<{ item: unknown; node: string }> = [];

	add(items: unknown[], node: string) {
		for (const item of items) this.written.push({ item, node });
	}

	/** The node the items were written in when all of them were, and they are spent; else null and none is spent. */
	handedBackFrom(items: unknown[]): string | null {
		if (items.length === 0) return null;
		const spent = [...this.written];
		let node: string | null = null;
		for (const item of items) {
			const at = spent.findIndex((each) => sameValue(each.item, item));
			if (at === -1) return null;
			node ??= spent[at]?.node ?? null;
			spent.splice(at, 1);
		}
		this.written.length = 0;
		this.written.push(...spent);
		return node;
	}
}
