import { expect, test } from "@playwright/test";
import { recordedBench } from "./recorded-bench";

// Cost and Cache over a day, on the bench's own figures: two runs of two calls, each reading or writing its prompt's start.
test("Cost and Cache over the day: each run's calls under it, by step the range's, a call opened from either", async ({
	page,
}) => {
	test.setTimeout(60_000);
	const bench = recordedBench("gbench-e2e-cost-");
	bench.seed(`const usage = [{ input_tokens: 9100, output_tokens: 50, input_token_details: { cache_creation: 9000 } }, { input_tokens: 9100, output_tokens: 50, input_token_details: { cache_read: 9000 } }];
for (const n of [1, 2]) {
	addRun("intake", "r" + n, today(n / 3), { calls: 0, startedBy: "graph-bench", byBench: true });
	["plan", "answer"].forEach((node, at) => records.calls.add({ graphId: "intake", name: "r" + n }, { kind: "model", n: at + 1, node, path: [node], step: at + 1,
		model: "claude-haiku-5-5", context: [{ role: "user", parts: [{ type: "text", text: "question " + n }] }], response: [{ type: "text", text: "answer" }],
		usage: usage[at], sentMs: at * 1000, firstContentMs: at * 1000 + 300, endedMs: at * 1000 + 900, state: "ended", source: "live" }));
}`);
	try {
		await page.setViewportSize({ width: 1536, height: 730 });
		const url = bench.start();
		await page.goto(`${url}#runs?tool=cost&when=today`);
		const costs = page.getByTestId("cost-call");
		await expect(costs).toHaveCount(4);
		await expect(page.getByTestId("run-divider")).toHaveCount(2);
		// the writer costs more than the reader of the same tokens, and is most of its run
		const shareOf = async (key: string) =>
			Number.parseInt(
				await page.locator(`[data-open-key="${key}"] .cost-share`).innerText(),
				10,
			);
		expect(await shareOf("intake/r1/0001")).toBeGreaterThan(50);
		expect(await shareOf("intake/r1/0002")).toBeLessThan(50);

		// by step: one line a step, over both runs, its calls under it
		await page.getByRole("button", { name: "by node" }).click();
		await expect(page.getByTestId("cost-node-cost")).toHaveCount(2);
		// the address holds the order
		await page.reload();
		await expect(page.getByTestId("cost-node-cost")).toHaveCount(2);
		await page.getByRole("button", { name: "in time" }).click();

		await costs.nth(1).click();
		await expect(page.locator('[data-component="call-cost"]')).toBeVisible();
		await page.getByTestId("tool-tab-cache").click();
		const reads = page.getByTestId("cache-call");
		await expect(reads).toHaveCount(4);
		await expect(reads.and(page.locator('[data-outcome="read"]'))).toHaveCount(
			2,
		);
		await reads.first().click();
		await expect(reads.first()).toHaveAttribute("aria-expanded", "true");
		await expect(page.locator('[data-component="call-cache"]')).toBeVisible();

		// a reload is at the same call
		await expect(page).toHaveURL(/r1\/0001/);
		await page.reload();
		await expect(reads.first()).toHaveAttribute("aria-expanded", "true");
	} finally {
		bench.stop();
	}
});
