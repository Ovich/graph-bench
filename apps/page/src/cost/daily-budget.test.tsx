// The daily budget at the top right: none given is a warning; what is spent of the day and of its extension; all spent, in
// red. Its detail opens on a click: components-gate.spec.ts.
import { expect, test } from "bun:test";
import type { ProjectSpending } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { DailyBudget } from "./daily-budget";

const spending = (
	spent: number,
	aDay = 15,
	extension = 0,
): ProjectSpending => ({
	aDay,
	extension,
	spent: { total: spent, experiments: spent, labs: 0, recordings: 0 },
	left: Math.max(0, aDay + extension - spent),
	startsAgainAt: "2026-12-31T00:00:00.000Z",
});
const shown = (given?: ProjectSpending) =>
	renderToStaticMarkup(<DailyBudget spending={given} />);

test("none given: a warning; a day's: spent of it, and of its extension beside it", () => {
	expect(shown()).toContain('class="budget-b none"');
	expect(shown()).toContain("No budget");
	expect(shown(spending(6.2))).toContain("$6.20 of $15<");
	expect(shown(spending(0.004, 2.5))).toContain("&lt; $0.01 of $2.50<");
	expect(shown(spending(6.2))).not.toContain('class="ext"');
	const extended = shown(spending(17.5, 15, 10));
	expect(extended).toContain("$17.50 of $15 + $10<");
	expect(extended).toMatch(/width:100%.*class="ext".*width:25%/);
	expect(extended).not.toContain("budget-b out");
});

test("nothing left of the day and its extension: said in red; a budget of $0 too", () => {
	expect(shown(spending(15))).toContain("budget-b out");
	expect(shown(spending(25, 15, 10))).toContain("budget-b out");
	expect(shown(spending(0, 0))).toContain("budget-b out");
});

test("the bar is one width, the day's budget and its extension sharing it as their dollars do", () => {
	expect(shown(spending(0, 15, 10))).toMatch(
		/flex-grow:15.*class="ext" style="flex-grow:10"/,
	);
});
