import { expect, test } from "@playwright/test";
import { recordedBench } from "./recorded-bench";

// The Client view over every run of the day, its reads the bench's own: whose events, their payloads whole, the way to
// State and back, what a run lacks said on its own line.
test("Client over the day: a called run's events inside the run that called it, a payload whole, the way to a change's state write", async ({
	page,
}) => {
	const bench = recordedBench("gbench-e2e-client-");
	const long = `It leaves tomorrow.${" And more.".repeat(60)} The end.`;
	bench.seed(`addRun("intake", "r1", today(0.3), { calls: 2 });
addEvents("intake/r1", [{ at: 300, kind: "status" }, { at: 900, kind: "change", channel: "answer", writes: ["answer"] },
	{ at: 1900, kind: "change", channel: "address", step: 0 }, { at: 2000, kind: "message", text: ${JSON.stringify(long)} }]);
addEntry("intake/r1", today(0.3));
addRun("profile", "r2", today(0.3), { calls: 1 });
addEntry("profile/r2", today(0.3), { parent: "intake/r1" });
addEvents("profile/r2", [{ at: 1200, kind: "status", node: "find" }]);
addRun("intake", "r3", today(0.6), { calls: 1, status: "success", values: undefined });`);
	try {
		await page.setViewportSize({ width: 1536, height: 730 });
		await page.goto(`${bench.start()}#runs?tool=client&when=today`);
		const row = (address: string) =>
			page.locator(`[data-open-key="${address}"]`);
		const pane = page.getByTestId("client-row-body");
		// one divider for the two of them, the called one's event at its time
		await expect(page.getByTestId("run-divider")).toHaveCount(2);
		const order = await page
			.locator('[data-component="client-row"], [data-component="mismatch-row"]')
			.evaluateAll((rows) =>
				rows.map((each) => (each as HTMLElement).dataset.openKey),
			);
		expect(order.indexOf("profile/r2/client/out/1")).toBe(
			order.indexOf("intake/r1/client/out/2") + 1,
		);
		await expect(row("profile/r2/client/out/1")).toContainText(
			"profile › find",
		);
		await expect(page.locator('[data-run="intake/r3"]')).toContainText(
			"output not recorded",
		);

		// the row holds it cut; what is opened, and copied, is whole
		await row("intake/r1/client/out/4").click();
		await pane.getByText("show all").click();
		await expect(pane).toContainText("The end.");
		await page.keyboard.press("Escape");
		await expect(pane).toHaveCount(0);

		// the change with no write, shown alone; every one again
		await page.getByTestId("client-mismatches").click();
		await expect(page.locator('[data-component="mismatch-row"]')).toHaveCount(
			1,
		);
		await expect(row("intake/r1/client/out/2")).toHaveCount(0);
		await page.getByTestId("client-mismatches").click();

		await row("intake/r1/client/out/2").getByTestId("client-to-state").click();
		await expect(page.getByTestId("tool-tab-state")).toHaveAttribute(
			"aria-selected",
			"true",
		);
		await expect
			.poll(() => page.evaluate(() => location.hash))
			.toContain("intake/r1?tool=state");
		expect(await page.evaluate(() => location.hash)).toContain(
			"channel=answer&step=1&row=2",
		);
	} finally {
		bench.stop();
	}
});
