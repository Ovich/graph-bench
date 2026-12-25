import { expect, test } from "@playwright/test";
import { recordedBench } from "./recorded-bench";

// Graph over a day: a graph its app defined another way at noon, runs whose steps were kept and runs whose were not, and
// a graph no definition was kept of.
test("Graph over the day: the runs together on the drawing, one of them alone, the way to a step's calls, and a graph with no definition kept", async ({
	page,
}) => {
	test.setTimeout(60_000);
	const bench = recordedBench("gbench-e2e-graph-");
	bench.seed(`const drawn = (ids) => { const all = ["__start__", ...ids, "__end__"]; const one = { nodes: all.map((id) => ({ id })), edges: all.slice(1).map((target, n) => ({ source: all[n], target })) }; return { xray: one, flat: one }; };
records.structures.keep("intake", drawn(["classify", "retrieve", "respond"]), today(0));
records.structures.keep("intake", drawn(["classify", "retrieve", "draft", "respond"]), today(0.5));
addRun("intake", "r1", today(0.2), { calls: 1, startedBy: "graph-bench", byBench: true });
addSteps("intake/r1", today(0.2), { topic: "order 1" }, [{ node: "classify", writes: { kind: "order" } }, { node: "respond", writes: { answer: "On its way." } }]);
addRun("intake", "r2", today(0.6), { calls: 2 });
addRun("intake", "r3", today(0.8), { calls: 3 }); addEntry("intake/r3", today(0.8));
addRun("offer", "r1", today(0.81), { calls: 1 }); addEntry("offer/r1", today(0.81), { ops: [{ op: "get", node: "inbox", namespace: ["mail"], key: "m1" }, { op: "get", node: "classify", namespace: ["mail"], key: "m1" }] });
records.structures.keep("research", drawn(["plan", "search:find", "write"]), today(0));
addRun("research", "r1", today(0.7), { calls: 0, startedBy: "studio" });
addSteps("research/r1", today(0.7), { topic: "tides" }, [{ node: "plan", writes: { plan: "a" } }, { node: "search", writes: { found: "b" } }]);
addRun("free", "r1", today(0.9), { calls: 0, startedBy: "studio" });`);
	try {
		await page.setViewportSize({ width: 1536, height: 730 });
		await page.goto(`${bench.start()}#runs?tool=graph&when=today`);
		const runs = page.getByTestId("graph-run");
		const node = (id: string) =>
			page.locator(`.graph-picture [data-node="${id}"]`);
		await expect(page.getByTestId("graph-line-intake")).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		await expect(runs).toHaveCount(3);
		await expect(page.getByTestId("node-sum-classify")).toContainText(
			"3 of 3 runs",
		);
		await expect(page.getByTestId("node-sum-retrieve")).toContainText(
			"2 of 3 runs",
		);
		await expect(page.getByTestId("definition-since")).toHaveCount(1);

		// one picked: its own definition, and its steps as they ran; Esc, all together again
		await runs.first().click();
		await expect(node("draft")).toHaveCount(0);
		await expect(node("classify")).toHaveAttribute("data-state", "ran");
		await page.keyboard.press("Escape");
		await expect(page.getByTestId("node-sum-draft")).toContainText(
			"1 of 3 runs",
		);

		// one whose steps were not kept: what did nothing that was seen is never told as not having run
		await runs.nth(1).click();
		await expect(page.locator(".graph-tool .facts")).toContainText(
			"of 4 steps recorded",
		);
		await node("respond").click();
		await expect(page.getByTestId("node-recorded")).toContainText(
			"not recorded",
		);
		await page.keyboard.press("Escape");
		await page.keyboard.press("Escape");

		// from a step to its calls, of every run of this graph: another's step of the same name has its own
		await node("classify").click();
		await page.getByTestId("step-in-calls").click();
		await expect(page.getByTestId("tool-tab-calls")).toHaveAttribute(
			"aria-selected",
			"true",
		);
		await expect(page.locator('[data-component="call-row"]')).toHaveCount(3);
		await page.goBack();

		// one thread's runs only, said here as in the other views, and every thread's again
		const all = page.url();
		await page.goto(`${all}&thread=thread-r2`);
		await expect(runs).toHaveCount(1);
		await page.getByTestId("thread-chip").click();
		await expect(runs).toHaveCount(3);

		// no definition of it kept: its runs and its steps are there all the same
		await page.getByTestId("graph-line-offer").click();
		await expect(runs).toHaveCount(1);
		await expect(page.getByTestId("graph-unavailable")).toBeVisible();
		await page.getByTestId("step-line").first().click();
		await expect(page.getByTestId("node-sum")).toContainText("1 of 1 runs");
		// one of them alone: in the order its steps began, its calls' time as theirs
		await runs.first().click();
		const steps = page.getByTestId("step-line");
		await expect(steps).toContainText(["classify", "inbox"]);
		await expect(steps.first()).toContainText(/1 call, 1/);

		// a subgraph that ran with nothing recorded of its inside is marked itself
		await page.getByTestId("graph-line-research").click();
		await runs.first().click();
		const box = (id: string) =>
			page.locator(`.graph-picture .subgraph[data-node="${id}"]`);
		await expect(box("search")).toContainText("✓");
		await page.getByTestId("graph-line-offer").click();
		await expect(page).toHaveURL(/offer/);

		// another time keeps the graph
		await page.reload();
		await expect(page.getByTestId("graph-line-offer")).toHaveAttribute(
			"aria-pressed",
			"true",
		);

		// no call of a range priced: no scale of dollars
		await page.goto(
			`${all.split("#")[0]}#runs?tool=cost&when=today&graph=research`,
		);
		await expect(page.getByTestId("tool-tab-cost")).toHaveAttribute(
			"aria-selected",
			"true",
		);
		await expect(page.locator(".cost-tool")).not.toContainText("dollars, 0");
	} finally {
		bench.stop();
	}
});
