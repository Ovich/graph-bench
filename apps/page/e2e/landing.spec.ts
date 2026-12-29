import { expect, test } from "@playwright/test";
import { recordedBench } from "./recorded-bench";

// L-a, L-5: an app project whose app graph is recorded and not served now (an older watch marked it unreachable). A fresh
// page is the runs of the last ten minutes; an address kept from records since gone lands there too, said quietly at the bar, never "No
// graph attached yet"; the Store view is there for any run, saying why it is empty (L-8); the address holds the run.
test("a gone address lands on the runs, said at the bar; a run's address opens it in its day; the Store view is there; a reload keeps the run", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1536, height: 864 });
	const bench = recordedBench("gbench-landing-");
	bench.seed(`addRun("profile_reading", "seeded-2", new Date(Date.now() - 120_000).toISOString(), { calls: 0, startedBy: "seeded" });
addRun("profile_reading", "seeded-3", new Date(Date.now() - 60_000).toISOString(), { calls: 0, startedBy: "seeded" });
records.graphs.upsert({ graphId: "profile_reading", url: "app:", language: "js", state: "cant-reach" });`);
	const hash = () =>
		page.evaluate(() => decodeURIComponent(location.hash.slice(1)));
	const run = (name: string) =>
		page.locator(`[data-run="profile_reading/${name}"]`);
	try {
		const url = bench.start();
		// L-a: a link to a graph and run the records no longer hold
		await page.goto(`${url}#intake/seeded-old`);
		await expect(run("seeded-3")).toBeVisible();
		await expect(run("seeded-2")).toBeVisible();
		await expect(page.getByTestId("empty-state")).toHaveCount(0);
		await expect(page.getByTestId("address-problem")).toContainText(
			"intake/seeded-old",
		);
		await expect(page.getByTestId("tool-tab-calls")).toHaveAttribute(
			"aria-selected",
			"true",
		);
		// L-8: the Store view is there as for any run; it says why it holds nothing
		await page.getByTestId("tool-tab-store").click();
		await expect(run("seeded-3")).toContainText("no store calls kept");

		// L-b: a graph named with no run: its picture; in another view, its runs alone
		await page.goto(`${url}#profile_reading?tool=calls`);
		await page.reload();
		await expect(page.getByTestId("graphs-filter")).toContainText(
			"profile_reading",
		);
		await expect(run("seeded-3")).toBeVisible();

		// L-5: a reload keeps the run the address names, and its view
		await page.goto(`${url}#profile_reading/seeded-2?tool=cost`);
		await page.reload();
		await expect(page.getByTestId("address-bar")).toContainText(
			"profile_reading/seeded-2",
		);
		await expect(page.getByTestId("tool-tab-cost")).toHaveAttribute(
			"aria-selected",
			"true",
		);
		await expect
			.poll(hash)
			.toContain("profile_reading/seeded-2?tool=cost&when=last-10-minutes");

		// L-5: an address naming a run since gone lands on the runs as a gone address does (L-a)
		await page.goto(`${url}#profile_reading/seeded-old?tool=calls`);
		await page.reload();
		await expect(run("seeded-3")).toBeVisible();
		await expect(page.getByTestId("address-problem")).toContainText(
			"seeded-old",
		);
	} finally {
		bench.stop();
	}
});
