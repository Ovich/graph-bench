// exp-spend (#1248): the head's spend reads labs, runs and their total; the bar and `over` hold the lab spend alone.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { BudgetLine } from "./experiment-head";

test("labs, runs and the total as text; the bar fills by the labs", () => {
	const html = renderToStaticMarkup(
		<BudgetLine
			spent={0.1}
			budget={0.5}
			runSpend={{ spent: 1, runs: 3, unpriced: 1 }}
		/>,
	);
	expect(html).toContain("labs");
	expect(html).toContain("(3 runs, 1 unpriced)");
	expect(html).toContain("total");
	expect(html).toContain("width:20%");
	expect(html).not.toContain("bud over");
	expect(html).toContain("runs are reported, not enforced");
});

test("over only once the labs reach the budget", () => {
	const html = renderToStaticMarkup(
		<BudgetLine
			spent={0.5}
			budget={0.5}
			runSpend={{ spent: 0, runs: 0, unpriced: 0 }}
		/>,
	);
	expect(html).toContain("bud over");
	expect(html).toContain("(0 runs)");
});
