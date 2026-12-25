import { expect, test } from "@playwright/test";
import { recordedBench } from "./recorded-bench";

// One run the bench saw whole, one it kept nothing of: no view may tell the second as a run that did nothing.
const VIEWS = ["calls", "client", "state", "store", "cost", "cache"];

test("a run a view did not see says why on its line, is counted apart, and is never a 0", async ({
	page,
}) => {
	test.setTimeout(60_000);
	const bench = recordedBench("gbench-e2e-unseen-");
	bench.seed(`const at = today(0.3);
addRun("intake", "r1", at, { calls: 2, startedBy: "graph-bench", byBench: true });
addSteps("intake/r1", at, { topic: "order 1" }, [{ node: "draft", writes: { draft: "On its way." } }]);
addEvents("intake/r1", [{ at: 200, kind: "status", text: "Looking" }]);
addEntry("intake/r1", at, { ops: [{ op: "put", namespace: ["orders"], key: "o1", value: "sent" }] });
addRun("intake", "r2", today(0.6), { calls: 0, startedBy: "studio", input: undefined, values: undefined });
addRun("offer", "r1", today(0.8), { calls: 0, startedBy: "studio", input: undefined, values: undefined });`);
	try {
		await page.setViewportSize({ width: 1536, height: 730 });
		const url = bench.start();
		await test.step("graph", async () => {
			await page.goto(`${url}#runs?tool=graph&when=today&graph=intake`);
			const facts = page.locator(".graph-tool .facts");
			await expect(facts.getByTestId("runs-without")).toContainText("1");
			await page.locator('[data-testid="graph-run"][data-name="r2"]').click();
			await expect(facts).not.toContainText(/(^|\s)0 |did not run/);
		});
		for (const view of VIEWS)
			await test.step(view, async () => {
				await page.goto(`${url}#runs?tool=${view}&when=today`);
				const facts = page.locator(".dt-bar .facts");
				await expect(facts.getByTestId("runs-without")).toContainText("2");
				await expect(facts.locator(".lead b")).toHaveText(/^[≈$]*[\d.,]+/);
				await expect(
					page.locator('[data-run="intake/r2"] [data-testid="run-says"]'),
				).toContainText(/not |without|kept/);

				// every run of the range unseen: no figure at all
				await page.goto(`${url}#runs?tool=${view}&when=today&graph=offer`);
				await expect(facts.locator(".lead b")).toHaveText("—");
				await expect(facts).not.toContainText(/(^|\s)0 /);
			});
	} finally {
		bench.stop();
	}
});
