import { expect, test } from "@playwright/test";
import { recordedBench } from "./recorded-bench";

// A read of the runs that fails says why and is made again on its own, never an endless "reading the runs…": it answers 500
// twice, then the runs come without a live seq.
test("a runs read that fails says so and retries until the runs come", async ({
	page,
}) => {
	const bench = recordedBench("gbench-runs-read-");
	bench.seed('addRun("profile_reading", "r2", today(0.5));');
	try {
		const url = bench.start();
		let failures = 2;
		await page.route("**/api/range/**", (route) =>
			failures-- > 0
				? route.fulfill({ status: 500, body: "records locked" })
				: route.continue(),
		);
		await page.goto(`${url}#runs?tool=calls&when=today`);
		await expect(page.getByTestId("range-read-failed")).toContainText(
			"records locked",
		);
		await expect(page.getByTestId("range-facts")).toHaveCount(0);
		await expect(page.getByTestId("call-row")).toHaveCount(1, {
			timeout: 15_000,
		});
		await expect(page.getByTestId("range-read-failed")).toHaveCount(0);
	} finally {
		bench.stop();
	}
});
