// The Store tool and the pair page's store as first drawn: their facts and rows, the reads and the alike folded, nothing
// opened before it is pressed.
import { expect, test } from "bun:test";
import type { RunDetail, StoreView } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { PairStore } from "./pair-store";
import {
	MANY_READS,
	PAIR_ORIGINAL,
	PAIR_VERSION,
	RUN_STORE,
	RUN_TASK_STEPS,
} from "./store.fixture";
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
	expect(toolOf(undefined)).toContain("reading the store…");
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

test("its facts: what it wrote of the items it touched, its operations, its miss, the case it was seeded from", () => {
	const markup = toolOf(RUN_STORE);
	expect(markup).toContain(
		'data-testid="store-written">3</b> written of 4 items',
	);
	expect(markup).toContain("<b>6</b> operations");
	expect(markup).toContain('class="fact warn"');
	expect(markup).toContain("<b>1</b> miss");
	expect(markup).toContain("seeded from <b>c-0412</b>");
	expect(markup).not.toContain("seed taken");
});

test("by item: written and missed under their namespace, the reads folded, nothing opened", () => {
	const markup = toolOf(RUN_STORE);
	expect(count(markup, 'data-testid="store-namespace"')).toBe(4);
	expect(count(markup, 'data-testid="store-row"')).toBe(4);
	expect(markup).toContain('data-kind="missed"');
	expect(markup).toContain(
		'aria-expanded="false" data-testid="store-reads"><span aria-hidden="true">▸</span>1 read in documents › u-7f3a',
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
		<PairStore
			a={PAIR_ORIGINAL}
			{...(b ? { b } : {})}
			labels={["original", "v4"]}
		/>,
	);

test("the pair's store: the rows that differ, then what both left alike and what neither changed, folded", () => {
	const markup = pairOf(PAIR_VERSION);
	expect(count(markup, 'data-testid="pair-store-row"')).toBe(2);
	expect(markup).toContain('data-testid="pair-store-same"');
	expect(markup).toContain("same on both sides <span>2</span>");
	expect(markup).toContain("unchanged by both <span>1</span>");
	expect(count(markup, 'aria-expanded="false"')).toBe(2);
	expect(markup).not.toContain('data-testid="pair-store-item"');
	expect(markup).toContain("seeded from c-0412");
	// each side's changes counted in its head
	expect(markup).toContain('<b class="add">+1 </b>');
	expect(markup).toContain('<b class="del">−1 </b>');
});

test("while the version is not replayed: the original's rows, each version cell grey, no fold", () => {
	const markup = pairOf();
	expect(count(markup, 'data-testid="pair-store-row"')).toBe(4);
	expect(count(markup, "not replayed yet")).toBe(4);
	expect(markup).not.toContain("same on both sides");
	expect(markup).not.toContain("unchanged by both");
});
