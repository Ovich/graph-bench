// The Store tool and the pair page's store as first drawn: their facts and rows, the reads and the alike folded, nothing
// opened before it is pressed.
import { expect, test } from "bun:test";
import type {
	RangeAnswerOf,
	RangeNothing,
	StoreView,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { STANDS } from "../calls/calls-tool.fixture";
import { rangeAnswer, rangeRun } from "../runs/range.fixture";
import {
	MANY_READS,
	PAIR_ORIGINAL,
	PAIR_VERSION,
	RUN_STORE,
} from "./store.fixture";
import { StoreDiff, storeFactOf } from "./store-diff";
import { StoreTool } from "./store-tool";
import { storeTotalsOf } from "./store-totals.fixture";

/** The view over runs with these stores, one each, the oldest first; a run without one says why. */
const toolOf = (...stores: (StoreView | RangeNothing)[]) =>
	inOrder(undefined, stores);
const byItem = (...stores: StoreView[]) => inOrder("item", stores);
const inOrder = (
	order: string | undefined,
	stores: (StoreView | RangeNothing)[],
) => {
	const runs = stores.map((_, at) => rangeRun(at + 1));
	const bare = rangeAnswer(runs, () => []);
	const answer = {
		...bare,
		totals: {
			...bare.totals,
			...storeTotalsOf(...stores.filter((store) => typeof store !== "string")),
		},
		rows: Object.fromEntries(
			stores.flatMap((store, at) =>
				typeof store === "string"
					? []
					: [
							[
								runs[at]?.address,
								[
									{
										...store,
										ops: store.ops.map((op) => ({ ...op, at: "" })),
									},
								],
							],
						],
			),
		),
		nothing: Object.fromEntries(
			stores.flatMap((store, at) =>
				typeof store === "string" ? [[runs[at]?.address, store]] : [],
			),
		),
	};
	return renderToStaticMarkup(
		<StoreTool
			place={{ ...STANDS, order }}
			range={{ answer: answer as unknown as RangeAnswerOf<"store"> }}
			liveSeq={0}
			onOpenCall={() => undefined}
		/>,
	);
};

const count = (markup: string, part: string) => markup.split(part).length - 1;

test("V4-1: a run with no store operation keeps its line, and says why", () => {
	const markup = toolOf(RUN_STORE, "no-store-hook", "none");
	expect(count(markup, 'data-testid="run-divider"')).toBe(3);
	expect(markup).toContain("recorded without the store hook");
	expect(markup).toContain("no store operation");
});

test("several runs: every operation under its run, the figures of all, each run's seed on its own line", () => {
	const markup = toolOf(RUN_STORE, RUN_STORE);
	expect(count(markup, 'data-testid="store-row"')).toBe(12);
	expect(markup).toContain('<b data-testid="store-operations">12</b>');
	expect(count(markup, "seeded from c-0412")).toBe(2);
	expect(markup).not.toContain('data-testid="store-seed"');
	// by item: one row per item, however many runs touched it
	const items = byItem(RUN_STORE, RUN_STORE);
	expect(count(items, 'data-testid="store-row"')).toBe(4);
	expect(items).toContain("2 runs, last r2");
});

test('its facts (SH3-14): its changes by kind, never "of" a count read as the store\'s, its operations, its miss, the case it was seeded from', () => {
	const markup = toolOf(RUN_STORE);
	expect(markup).toContain(
		'data-testid="store-written">3</b> changes: 1 added, 1 edited, 1 removed',
	);
	expect(markup).not.toContain("changed of");
	// G-8: the operations by op, so they add up beside the items the chips count, said as items
	expect(markup).toContain(
		'<b data-testid="store-operations">6</b> operations: 2 get, 2 put, 1 search, 1 delete',
	);
	expect(markup).toContain('<span class="f">operations</span>');
	expect(markup).toContain('class="fact warn"');
	expect(markup).toContain("<b>1</b> miss");
	expect(markup).toContain("seeded from <b>c-0412</b>");
	expect(markup).not.toContain("seed taken");
});

test("by item (D1-1, its prototype): written and missed first, each as namespace › key, the reads folded after them, nothing opened", () => {
	const markup = byItem(RUN_STORE);
	expect(markup).not.toContain('data-testid="store-namespace"');
	expect(count(markup, 'data-testid="store-row"')).toBe(4);
	expect(markup).toContain('data-kind="missed"');
	expect(markup).toMatch(
		/profile_writes ›\s*<\/span><span[^>]*>u-7f3a ›\s*<\/span><\/i><span class="name-start">bio</,
	);
	const fold =
		'aria-expanded="false" data-testid="store-reads"><span aria-hidden="true">▸</span>1 read in documents › u-7f3a';
	expect(markup).toContain(fold);
	expect(markup.indexOf(fold)).toBeGreaterThan(
		markup.lastIndexOf('data-testid="store-row"'),
	);
	expect(markup).not.toContain('data-testid="store-item"');
	expect(markup).not.toContain('data-testid="inspector"');
	// the chips, each with its count
	expect(markup).toContain('data-testid="kind-chip-added"');
	expect(markup).toContain('data-testid="kind-chip-missed"');
});

test("a captured run says when its seed was taken; its many reads are one fold", () => {
	const markup = byItem(MANY_READS);
	expect(markup).toContain("seed taken <b>");
	expect(markup).not.toContain("seeded from");
	expect(markup).toContain("121 read in documents › u-7f3a");
	expect(count(markup, 'data-testid="store-row"')).toBe(4);
});

const pairOf = (b?: StoreView) =>
	renderToStaticMarkup(
		<StoreDiff
			a={PAIR_ORIGINAL}
			{...(b ? { b } : {})}
			labels={["original", "v4"]}
		/>,
	);

test("T50: the pair's store is one diff, the version against the original, at paths from the item's key; what both left alike and what neither changed folded, counted", () => {
	const markup = pairOf(PAIR_VERSION);
	expect(markup).toContain("v4 against original");
	expect(count(markup, 'data-testid="pair-store-row"')).toBe(2);
	// each item a diff of its JSON: tier, gold on the original, silver on the version, at its own path
	expect(count(markup, 'data-testid="value-diff"')).toBe(2);
	expect(markup).toContain('<span class="jv-path">tier</span>');
	expect(markup).toContain("gold");
	expect(markup).toContain("silver");
	expect(markup).toContain("2 items both left alike ▸");
	expect(markup).toContain("1 item neither changed ▸");
	expect(count(markup, 'aria-expanded="false"')).toBe(2);
});

test("T128 (V2-9): the pair's store lists each side's search outside the seed apart from its misses, as the CLI does", () => {
	const search = {
		step: 2,
		node: "read_notes",
		seq: 4,
		op: "search",
		namespace: ["notes"],
		result: [],
		miss: true,
	} as unknown as NonNullable<StoreView["searchedOutside"]>[number];
	const markup = pairOf({ ...PAIR_VERSION, searchedOutside: [search] });
	expect(markup).toContain('data-testid="pair-store-outside"');
	expect(markup).toContain(
		"<b>v4</b> · searched outside the seed · <code>read_notes@2 search [&quot;notes&quot;]</code>",
	);
	expect(pairOf(PAIR_VERSION)).not.toContain("pair-store-outside");
});

test("while the version is not replayed: what the original changed against the seed, no fold", () => {
	const markup = pairOf();
	expect(markup).toContain("What original changed in the graph&#x27;s store");
	expect(count(markup, 'data-testid="pair-store-row"')).toBe(4);
	expect(markup).not.toContain("both left alike");
});

test("T112: the searches outside the seed said in the CLI's words, their ops marked apart from a miss", () => {
	const markup = byItem({
		...RUN_STORE,
		searchedOutside: [
			RUN_STORE.ops[1] as unknown as NonNullable<
				StoreView["searchedOutside"]
			>[number],
		],
	});
	expect(markup).toContain(
		'title="a version may find items the original never read; declare it under store.seed"',
	);
	expect(markup).toContain("searched outside the seed");
	expect(count(markup, 'class="remark outside"')).toBe(1);
	// the miss count is the misses alone
	expect(count(markup, 'class="remark warn"')).toBe(1);
	expect(toolOf(RUN_STORE)).not.toContain("searched outside the seed");
});

test("T127 round 2: closed, the pair's store says how many items differ between the two versions, never the CLI's changes of one run", () => {
	expect(storeFactOf(PAIR_ORIGINAL, PAIR_VERSION)).toBe("2 items differ");
	expect(storeFactOf(PAIR_ORIGINAL, PAIR_ORIGINAL)).toBe("nothing differs");
	expect(storeFactOf(PAIR_ORIGINAL)).toBe("4 items changed, not replayed yet");
});

test("an item each run wrote under an id of its own is one item, its name without the id, only what changed in it drawn", () => {
	const left = (id: string, title: string): StoreView => ({
		...RUN_STORE,
		seed: [],
		changes: [
			{
				namespace: ["drafts", id],
				key: `write:${id}/draft`,
				change: "add",
				after: { title, pages: 2 },
			},
		],
	});
	const [a, b] = [
		left("2c305f73-a24b-52bd-bde4-962703084a08", "Head chef"),
		left("4d9ed20c-2859-5098-98d1-0813ba314af1", "Sous chef"),
	];
	expect(storeFactOf(a, b)).toBe("1 item differs");
	const markup = renderToStaticMarkup(
		<StoreDiff a={a} b={b} labels={["original", "v4"]} />,
	);
	expect(count(markup, 'data-testid="pair-store-row"')).toBe(1);
	expect(markup).toContain(">write:…/draft<");
	expect(markup).toContain('<span class="jv-path">title</span>');
	expect(markup).toContain("1 unchanged");
});
