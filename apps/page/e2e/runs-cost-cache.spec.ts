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
	// ten minutes apart: past what the cache holds, not past what is looked back on
	addRun("intake", "r" + n, new Date(Date.parse(today(0.5)) + n * 600_000).toISOString(), { calls: 0, startedBy: "graph-bench", byBench: true });
	["plan", "answer"].forEach((node, at) => records.calls.add({ graphId: "intake", name: "r" + n }, { kind: "model", n: at + 1, node, path: [node], step: at + 1,
		model: "claude-haiku-5-5", context: [{ role: "system", parts: [{ type: "text", text: "You are " + node, cacheControl: { type: "ephemeral", ttl: "5m" } }] }, { role: "user", parts: [{ type: "text", text: "question " + n }] }], response: [{ type: "text", text: "answer" }],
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
		await expect(page).toHaveURL(/order=node/);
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

		// beside the call opened, a reason is there still, whole or short
		const reasons = page.locator(".cache-list .namecell.reasoned");
		for (const reason of await reasons.all()) {
			const widths = await reason
				.locator(".long, .short")
				.evaluateAll((all) => all.map((each) => each.clientWidth));
			expect(widths.filter((width) => width > 0)).toHaveLength(1);
		}

		// a call that wrote again what one before it had in the cache leads to that one
		await page.locator('[data-open-key="intake/r2/0001"]').click();
		await page.getByTestId("missed-from").click();
		await expect(reads.first()).toHaveAttribute("aria-expanded", "true");

		// a reload is at the same call
		await expect(page).toHaveURL(/r1\/0001/);
		await page.reload();
		await expect(reads.first()).toHaveAttribute("aria-expanded", "true");
	} finally {
		bench.stop();
	}
});
