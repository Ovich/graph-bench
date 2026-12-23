// The Store tool and the pair page's store as first drawn: their facts and rows, the reads and the alike folded, nothing
// opened before it is pressed.
import { expect, test } from "bun:test";
import type { RunDetail, StoreView } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import {
	MANY_READS,
	PAIR_ORIGINAL,
	PAIR_VERSION,
	RUN_STORE,
	RUN_TASK_STEPS,
} from "./store.fixture";
import { StoreDiff } from "./store-diff";
import { StoreTool } from "./store-tool";

const run: RunDetail = {
	graphId: "agent_js",
	name: "r12",
	address: "agent_js/r12",
	threadId: "t1",
	runId: "lg-r12",
	status: "success",
	startedBy: "graph-bench",
	byBench: true,
	startedAt: "2026-12-22T09:41:00.000Z",
	endedAt: "2026-12-22T09:41:09.000Z",
	calls: 0,
	tools: 0,
	callsFrom: "stream",
	readFromState: null,
	cost: 0,
	readShare: null,
	tasks: RUN_TASK_STEPS.map((step) => ({
		namespace: "",
		node: `n${step}`,
		taskId: `t${step}`,
		step,
		startedAt: "2026-12-22T09:41:00.000Z",
	})),
	checkpoints: [],
	worktree: "",
	commit: "",
};

const toolOf = (view: StoreView | { problem: string } | undefined) =>
	renderToStaticMarkup(
		<StoreTool
			run={run}
			calls={[]}
			reading={view && ("problem" in view ? view : { value: view })}
			onOpenCall={() => undefined}
		/>,
	);

const count = (markup: string, part: string) => markup.split(part).length - 1;

test("while the store is read, it says so; an instance with no store read for runs, as a run with none", () => {
	expect(toolOf(undefined)).toMatch(
		/data-component="Loading"[^>]*data-testid="store-reading"/,
	);
	expect(toolOf({ problem: "404 Not Found" })).toContain(
		"No store call in this run.",
	);
	expect(toolOf({ problem: "500 boom" })).toContain(
		"the store could not be read (500 boom)",
	);
	expect(toolOf({ ...RUN_STORE, ops: [] })).toContain(
		"No store call in this run.",
	);
});

test("V4-1: a run whose store no hook could capture says why, never the empty view", () => {
	const gap =
		"the store hook captures Node graphs only, and agent_py is Python";
	const markup = toolOf({ ...RUN_STORE, ops: [], uncaptured: gap });
	expect(markup).toContain(`No store calls kept: ${gap}.`);
	expect(markup).not.toContain("No store call in this run.");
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
	expect(markup).toContain('<span class="f">items</span>');
	expect(markup).toContain('class="fact warn"');
	expect(markup).toContain("<b>1</b> miss");
	expect(markup).toContain("seeded from <b>c-0412</b>");
	expect(markup).not.toContain("seed taken");
});

test("by item (D1-1, its prototype): written and missed first, each as namespace › key, the reads folded after them, nothing opened", () => {
	const markup = toolOf(RUN_STORE);
	expect(markup).not.toContain('data-testid="store-namespace"');
	expect(count(markup, 'data-testid="store-row"')).toBe(4);
	expect(markup).toContain('data-kind="missed"');
	expect(markup).toMatch(
		/profile_writes › <\/span><span[^>]*>u-7f3a › <\/span><\/i><span class="store-key">bio</,
	);
	const fold =
		'aria-expanded="false" data-testid="store-reads"><span aria-hidden="true">▸</span>1 read in documents › u-7f3a';
	expect(markup).toContain(fold);
	expect(markup.indexOf(fold)).toBeGreaterThan(
		markup.lastIndexOf('data-testid="store-row"'),
	);
	// the filter before the pills
	expect(markup.indexOf('class="dt-q"')).toBeLessThan(
		markup.indexOf('data-testid="kind-chip-'),
	);
	expect(markup).not.toContain('data-testid="store-item"');
	expect(markup).not.toContain('data-testid="inspector"');
	// each step of the run in the strip, a mark only where something happened
	expect(count(markup, 'class="m-write"')).toBe(3);
	expect(markup).toContain('title="step 4: read outside the seed"');
	// the chips, each with its count
	expect(markup).toContain('data-testid="kind-chip-added"');
	expect(markup).toContain('data-testid="kind-chip-missed"');
});

test("a captured run says when its seed was taken; its many reads are one fold", () => {
	const markup = toolOf(MANY_READS);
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
	expect(markup).toContain("v4 against original · 2 items end apart");
	expect(count(markup, 'data-testid="pair-store-row"')).toBe(2);
	// tier: gold on the original, silver on the version, at its own path
	expect(markup).toMatch(
		/<span class="sd-path">tier<\/span><span class="sd-sign">−<\/span><span class="sd-value">&quot;gold&quot;/,
	);
	expect(markup).toContain("&quot;silver&quot;");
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
	expect(markup).toContain("original against the seed · v4 not replayed yet");
	expect(count(markup, 'data-testid="pair-store-row"')).toBe(4);
	expect(markup).not.toContain("both left alike");
});

test("T112: the searches outside the seed said in the CLI's words, their ops marked apart from a miss", () => {
	const markup = toolOf({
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

test("T127 round 2: the pair's count says what it counts, items that end apart in the two versions, never the CLI's changes of one run", () => {
	expect(pairOf(PAIR_VERSION)).toContain(
		"v4 against original · 2 items end apart",
	);
	expect(pairOf()).toMatch(/· \d+ items? changed from the seed/);
});
