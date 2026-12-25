import { expect, type Page, test } from "@playwright/test";
import { recordedBench } from "./recorded-bench";

// State over a day: each run's channels under its line, its steps, and what a run whose steps were not kept can say.
const line = (page: Page, key: string) =>
	page.locator(`[data-open-key="${key}"]`);
const hashOf = (page: Page) => page.evaluate(() => location.hash);

test("State over the day: a run's step shown leaves the others at their end; a channel whole; a run without steps; the way to Graph and back", async ({
	page,
}) => {
	test.setTimeout(60_000);
	await page.setViewportSize({ width: 1536, height: 730 });
	const bench = recordedBench("gbench-e2e-state-");
	const long = `${"A long draft. ".repeat(400)}The end.`;
	bench.seed(`records.state.setSchemas("intake", { stateSchema: { properties: {
	topic: { type: "string" }, draft: { type: "string" }, count: { type: "integer" }, unused: { type: "string" } } } });
for (const n of [1, 2]) {
	const at = today(n / 5);
	addRun("intake", "r" + n, at, { calls: 1, startedBy: "graph-bench", byBench: true });
	addSteps("intake/r" + n, at, { topic: "order " + n }, [
		{ node: "write", writes: { draft: "first " + n } },
		{ node: "check", writes: { count: n === 1 ? 1 : "two" } },
		{ node: "write", writes: { draft: n === 1 ? "second 1" : ${JSON.stringify(long)} } },
	]);
}
addRun("intake", "r3", today(0.7), { calls: 1, input: { topic: "order 3" }, values: { topic: "order 3", draft: "from the app" } });
addRun("offer", "r9", today(0.9), { calls: 1, input: undefined, values: undefined });`);
	try {
		const url = bench.start();
		await page.goto(`${url}#runs?tool=state&when=today`);
		const pane = page.getByTestId("state-channel");
		const first = line(page, "intake/r1/state:draft");
		const second = line(page, "intake/r2/state:draft");
		await expect(first).toContainText("second 1");

		// what a run left alone is folded, and one press away
		await expect(line(page, "intake/r1/state:unused")).toHaveCount(0);
		await page
			.getByRole("button", { name: /not written by this run/ })
			.first()
			.click();
		await expect(line(page, "intake/r1/state:unused")).toBeVisible();

		// a write pressed: that run's state after it, the other's as it ended
		await first.locator(".wrote").first().click();
		await expect(page.getByTestId("state-step")).toContainText(
			"State after step 1 of intake/r1",
		);
		await expect(first).toContainText("first 1");
		await expect(second).toContainText("A long draft.");
		await expect(pane).toContainText("Written at this step");
		await page.getByRole("button", { name: "show the end" }).click();
		await expect(first).toContainText("second 1");

		// the row holds it cut; what is opened is whole
		await second.click();
		await pane.getByText("show all").first().click();
		await expect(pane).toContainText("The end.");
		expect(await hashOf(page)).toContain("intake/r2?tool=state");
		await page.keyboard.press("Escape");
		await expect(pane).toHaveCount(0);

		// a value that is not what the graph declares is counted, and opened from its count
		await page.getByTestId("state-mismatches").click();
		await expect(pane).toContainText("the graph declares");

		// no steps kept: what it was given and ended with, said on its line; one with nothing keeps its line
		const app = page.locator('[data-run="intake/r3"]');
		await expect(app).toContainText("steps not recorded");
		await line(page, "intake/r3/state:draft").click();
		await expect(pane).toContainText("from the app");
		await expect(page.locator('[data-run="offer/r9"]')).toBeVisible();

		// filtered, a folded channel is found
		await page.getByPlaceholder("Filter channels").fill("unused");
		await expect(line(page, "intake/r2/state:unused")).toBeVisible();
		await page.getByPlaceholder("Filter channels").fill("");

		await first.locator(".col-by button").first().click();
		await expect(page.getByTestId("tool-tab-graph")).toHaveAttribute(
			"aria-selected",
			"true",
		);
		await page.goBack();
		await expect(first).toBeVisible();
	} finally {
		bench.stop();
	}
});
