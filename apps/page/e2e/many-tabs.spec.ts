import { expect, type Page, test } from "@playwright/test";
import { recordedBench } from "./recorded-bench";

// A browser gives a site six connections, all its tabs together. Each tab held one for its live feed, so the sixth tab
// open on a bench never loaded. The tabs share one feed: any number of them load, and each hears a change.
const TABS = 8;

test("eight tabs of one browser on the page all load over one live feed, and each shows a run started since", async ({
	context,
}) => {
	const bench = recordedBench("gbench-many-tabs-");
	bench.seed(
		'addRun("application", "r1", new Date(Date.now() - 60_000).toISOString());',
	);
	try {
		const url = bench.start();
		let feeds = 0;
		context.on("request", (request) => {
			if (request.url().endsWith("/api/live")) feeds++;
		});
		const tabs: Page[] = [];
		for (let n = 0; n < TABS; n++) {
			const tab = await context.newPage();
			await tab.goto(url);
			await expect(tab.locator('[data-run="application/r1"]')).toBeVisible();
			tabs.push(tab);
		}
		expect(feeds).toBe(1);

		// the tab reading the feed closes: another takes it over, and the change after reaches every tab left
		await tabs.shift()?.close();
		await expect.poll(() => feeds).toBe(2);
		bench.seed('addRun("application", "r2", today(1));');
		for (const tab of tabs)
			await expect(tab.locator('[data-run="application/r2"]')).toBeVisible();
	} finally {
		bench.stop();
	}
});
