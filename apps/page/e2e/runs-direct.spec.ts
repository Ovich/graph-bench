import { expect, test } from "@playwright/test";
import { recordedBench } from "./recorded-bench";

// Every view opened at its own address, as a reload or a link kept does: a graph with a definition, one without, one
// whose id holds a `/`; with a run, with a call, with the run's own page.
const VIEWS = ["calls", "client", "state", "store", "cost", "cache", "graph"];

test("each view opens at a run's address, at a call's and at the run itself, and draws again on a reload", async ({
	page,
}) => {
	test.setTimeout(110_000);
	const bench = recordedBench("gbench-e2e-direct-");
	bench.seed(`const ids = ["__start__", "classify", "retrieve", "__end__"];
const one = { nodes: ids.map((id) => ({ id })), edges: ids.slice(1).map((target, n) => ({ source: ids[n], target })) };
records.structures.keep("intake", { xray: one, flat: one }, today(0));
for (const [graph, at] of [["intake", 0.2], ["offer", 0.4], ["shop/returns", 0.6]]) {
	addRun(graph, "r1", today(at), { calls: 2, startedBy: "graph-bench", byBench: true });
	addSteps(graph + "/r1", today(at), { topic: "order 1" }, [{ node: "classify", writes: { kind: "order" } }]);
	addRun(graph, "r2", today(at + 0.1), { calls: 2, status: "error", error: "no stock" });
	addEntry(graph + "/r2", today(at + 0.1));
}`);
	const faults: string[] = [];
	page.on("pageerror", (error) => faults.push(error.message));
	try {
		await page.setViewportSize({ width: 1536, height: 730 });
		const url = bench.start();
		const drawn = page.locator(
			'[data-testid="run-divider"], [data-testid="graph-run"][aria-pressed="true"]',
		);
		const open = async (hash: string) => {
			await page.goto("about:blank");
			await page.goto(`${url}#${hash}`);
			await expect(drawn.first(), hash).toBeVisible();
			await expect(page.getByTestId("view-failed"), hash).toHaveCount(0);
		};
		for (const view of VIEWS)
			await test.step(view, async () => {
				for (const graph of ["intake", "offer", "shop%252Freturns"])
					for (const rest of ["r1?", "r2?", "r2/0001?", "r2?pane=run&"])
						await open(`${graph}/${rest}tool=${view}&when=today`);
				await page.reload();
				await expect(drawn.first()).toBeVisible();
			});
		expect(faults).toEqual([]);

		// before any answer of the run or of the definition has come
		await page.route(/\/(structure|api\/runs\/)/, () => {});
		await open("offer/r1?tool=graph&when=today");
		await page.unrouteAll();

		// the failed one after the one shown, of a graph whose id holds a `/`
		await open("offer/r2?tool=calls&when=today&pane=run");
		await page.getByTestId("range-failed").click();
		await expect(page).toHaveURL(/shop%252Freturns\/r2\?/);
		await expect(page.getByTestId("run-pane")).toContainText("no stock");
	} finally {
		bench.stop();
	}
});

test("a view that cannot be drawn says so in its place; the menu, the time and the other views stay", async ({
	page,
}) => {
	const bench = recordedBench("gbench-e2e-fault-");
	bench.seed(`addRun("intake", "r1", today(0.5), { calls: 1 });`);
	try {
		const url = bench.start();
		// an answer no bench gives, but for the thread every run has, which the views share: what a fault in the view's own
		// code does
		await page.route("**/api/range/cost*", (route) =>
			route.fulfill({
				json: { runs: [{ threadId: "t1" }], totals: {}, graphs: [], rows: {} },
			}),
		);
		await page.goto(`${url}#runs?tool=cost&when=today`);
		await expect(page.getByTestId("view-failed")).toBeVisible();
		await expect(page.getByTestId("tool-tab-cost")).toBeVisible();
		await page.getByTestId("tool-tab-calls").click();
		await expect(page.getByTestId("view-failed")).toHaveCount(0);
		await expect(page.locator('[data-run="intake/r1"]')).toBeVisible();
	} finally {
		bench.stop();
	}
});
