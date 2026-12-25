import { expect, test } from "bun:test";
import type { RangeTotals } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { TODAY } from "../runs";
import { PAGE_TOOLS } from "./page-tools";
import { RunsHeader } from "./runs-header";

const drawn = (totals?: RangeTotals) =>
	renderToStaticMarkup(
		<RunsHeader
			range={TODAY}
			onRange={() => {}}
			graphs={null}
			tool="calls"
			onTool={() => {}}
			totals={totals}
			onNext={() => {}}
		/>,
	);
const textOf = (html: string) => html.replace(/<[^>]*>/g, "");
const totals = (over: Partial<RangeTotals> = {}): RangeTotals => ({
	runs: 342,
	failed: 2,
	waiting: 0,
	running: 0,
	calls: 1474,
	cost: 1.2345,
	notPriced: 0,
	rows: 1474,
	...over,
});

test("L-8: the tabs at first paint, nothing read, are the tabs once it is", () => {
	const tabsOf = (html: string) =>
		[...html.matchAll(/data-testid="tool-tab-(\w+)"/g)].map(([, tool]) => tool);
	expect(tabsOf(drawn())).toEqual(PAGE_TOOLS.map(({ tool }) => tool));
	expect(tabsOf(drawn(totals()))).toEqual(tabsOf(drawn()));
});

test("what is shown in figures; none before it is read", () => {
	expect(drawn()).not.toContain("range-facts");
	const words = textOf(drawn(totals()));
	expect(words).toContain("342 runs");
	expect(words).toContain("1,474 model calls");
	expect(words).toContain("2 failed");
	expect(words).not.toContain("waiting");
});

test("a cost that is not known is said, never as zero", () => {
	const words = textOf(drawn(totals({ cost: null, notPriced: 1474 })));
	expect(words).toContain("—");
	expect(words).not.toContain("$0");
});
