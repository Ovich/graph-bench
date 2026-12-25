import { expect, test } from "@playwright/test";
import { recordedBench } from "./recorded-bench";

// The Store view over every run of the day, its reads the bench's own: an item followed from run to run, its values whole.
test("Store over the day: an item's operations across the runs, its value whole, and the way to one of them in order", async ({
	page,
}) => {
	const bench = recordedBench("gbench-e2e-store-runs-");
	const bio = (n: number) =>
		`${"Likes long walks. ".repeat(20)}Seen in run ${n}.`;
	const NAMESPACE = '["profile", "u-7"]';
	bench.seed(`const get = (result) => ({ op: "get", namespace: ${NAMESPACE}, key: "bio", result, node: "load" });
const put = (value) => ({ op: "put", namespace: ${NAMESPACE}, key: "bio", value, node: "save", step: 2 });
const held = (value) => [{ namespace: ${NAMESPACE}, key: "bio", value }];
const bio1 = ${JSON.stringify(bio(1))}, bio3 = ${JSON.stringify(bio(3))};
addRun("intake", "r1", today(0.2)); addEntry("intake/r1", today(0.2), { ops: [get(null), put(bio1)] });
addRun("intake", "r2", today(0.4)); addEntry("intake/r2", today(0.4), { held: held(bio1), ops: [get(bio1)] });
addRun("intake", "r3", today(0.6)); addEntry("intake/r3", today(0.6), { held: held(bio1), ops: [get(bio1), put(bio3)] });
addRun("intake", "r4", today(0.8));`);
	try {
		await page.setViewportSize({ width: 1536, height: 730 });
		await page.goto(`${bench.start()}#runs?tool=store&when=today`);
		const rows = page.getByTestId("store-row");
		const pane = page.getByTestId("store-item");
		await expect(rows).toHaveCount(5);
		await expect(page.getByTestId("run-divider")).toHaveCount(4);
		await expect(page.locator('[data-run="intake/r4"]')).toContainText(
			"without the store hook",
		);
		await expect(page.getByTestId("store-operations")).toHaveText("5");

		await page.getByRole("button", { name: "by item" }).click();
		await expect(rows).toHaveCount(1);
		await rows.click();
		// each run that wrote it, the newest first, and the one that only read it
		await expect(pane.getByTestId("store-write")).toHaveCount(2);
		await pane.getByText("only read by 1 run").click();
		await expect(pane.getByTestId("store-open-run")).toHaveText([
			"intake/r3",
			"intake/r1",
			"intake/r2",
		]);
		await expect(pane.locator('[data-component="store-change"]')).toContainText(
			"Seen in run 3.",
		);

		// in order, at that run, the operation opened: what that run alone changed
		await pane.getByTestId("store-open-run").first().click();
		await expect(page.locator('[data-run="intake/r3"]')).toBeInViewport();
		await expect(
			page.locator('[data-open-key="intake/r3/op:1"]'),
		).toHaveAttribute("aria-expanded", "true");
		await expect(pane.getByTestId("store-op")).toHaveCount(2);
		await expect(pane.locator('[data-component="store-change"]')).toContainText(
			"Seen in run 1.3.",
		);
	} finally {
		bench.stop();
	}
});

test("a long key is cut in its middle: what an operation found and its step stay in view", async ({
	page,
}) => {
	const bench = recordedBench("gbench-e2e-store-long-");
	const key = `what-they-said-of-${"the-work-they-did-and-".repeat(12)}last-year`;
	bench.seed(`addRun("intake", "r1", today(0.2));
addEntry("intake/r1", today(0.2), { ops: [{ op: "put", namespace: ["profile", "u-7"], key: ${JSON.stringify(key)}, value: "short", node: "save", step: 2 }] });`);
	try {
		await page.setViewportSize({ width: 1536, height: 730 });
		await page.goto(`${bench.start()}#runs?tool=store&when=today`);
		const row = page.getByTestId("store-row");
		await expect(row.getByText("last-year")).toBeInViewport({ ratio: 1 });
		await expect(row.locator(".what")).toBeInViewport({ ratio: 1 });
		await expect(row.locator(".col-by")).toBeInViewport({ ratio: 1 });
	} finally {
		bench.stop();
	}
});
