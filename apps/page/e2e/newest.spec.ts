import { expect, test } from "@playwright/test";
import { recordedBench } from "./recorded-bench";

// G-1, G-3, G-6, G-7: the client's turn, made up. The agent's last act named a seeded run hours ago; the app's own runs
// came since (they write no Activity), one still running, and an older run left "running". A fresh page (the hub's link
// opens the page's plain address) and `n` each stand at the true newest, the end of the list; the foot says the turn's
// runs in time.
test("a fresh page and n stand at the run started last, never the agent's old act; so does one graph's list", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1536, height: 864 });
	const bench = recordedBench("gbench-newest-");
	bench.seed(`clock = new Date(today(0.1));
addRun("intake", "seeded-it-en-v1-ai", today(0.1), { startedBy: "seeded" });
records.activity.add({ kind: "verb", act: true, graphId: "intake", run: "seeded-it-en-v1-ai",
	command: "gbench seeded intake --label seeded-it-en-v1-ai", text: "seeded" });
for (let n = 1; n <= 40; n++) addRun("intake", "s" + n, today(0.1 + n / 100), { calls: 2, startedBy: "seeded" });
addRun("profile_reading", "r156", today(0.6), { status: "running" });
addRun("application", "r398", today(0.7));
addRun("application", "r399", today(0.8), { status: "running" });
addRun("intake", "r30", today(0.9));`);
	const last = page.getByTestId("run-divider").last();
	const atEnd = () =>
		page
			.locator(".run-rows")
			.evaluate(
				(list) => list.scrollHeight - list.clientHeight - list.scrollTop < 2,
			);
	try {
		const url = bench.start();
		// G-1: the page's plain address, as the hub opens it
		await page.goto(url);
		await expect(last).toHaveAttribute("data-run", "intake/r30");
		await expect(last).toBeInViewport();
		expect(await atEnd()).toBe(true);
		// G-7: the foot says the turn's runs, in time after the old act (the bench's own start rows come later still)
		await page.getByTestId("activity-toggle").click();
		const said = page.getByTestId("activity-rows");
		await expect(said).toContainText("intake/r30 ran in the app");
		const text = (await said.textContent()) ?? "";
		expect(text.indexOf("seeded")).toBeLessThan(
			text.indexOf("application/r398"),
		);
		expect(text.indexOf("application/r398")).toBeLessThan(
			text.indexOf("intake/r30 ran in the app"),
		);
		await page.getByTestId("activity-toggle").click();

		// G-3: one graph's runs, from one of its older ones: its newest is last, though a newer one ran elsewhere
		await page.goto(`${url}#application/r398?tool=calls`);
		await expect(
			page.locator('[data-run="application/r398"]'),
		).toBeInViewport();
		await page.goto(`${url}#application?tool=calls`);
		await expect(last).toHaveAttribute("data-run", "application/r399");
		await expect(page.getByTestId("run-divider")).toHaveCount(2);

		// G-6: n, from anywhere up the list, is the run started last
		await page.goto(`${url}#intake/s2?tool=calls`);
		await expect(page.locator('[data-run="intake/s2"]')).toBeInViewport();
		expect(await atEnd()).toBe(false);
		await page.locator("body").click({ position: { x: 5, y: 5 } });
		await page.keyboard.press("n");
		await expect(last).toHaveAttribute("data-run", "intake/r30");
		await expect(last).toBeInViewport();
		await expect.poll(atEnd).toBe(true);
	} finally {
		bench.stop();
	}
});
