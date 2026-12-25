import { expect, test } from "@playwright/test";
import { recordedBench } from "./recorded-bench";

// A day as full as a real one: 342 runs and 1,474 model calls. What is read is drawn within 0.3 s, only what is in view is
// in the page, and scrolling through it all keeps the frames coming.
const DRAWN_WITHIN_MS = 300;
/** Two frames of 60 a second: one lost now and then is the machine's, half of them would be the page's. */
const FRAME_MS = 34;

test("342 runs and 1,474 calls are drawn within 0.3 s of their answer, a screen of them at a time, and scroll smoothly", async ({
	page,
}) => {
	const bench = recordedBench("gbench-size-");
	bench.seed(`let left = 1474 - 110;
for (let n = 1; n <= 342; n++) {
	const calls = n === 200 ? 110 : n % 10 === 8 ? 0 : Math.min(5 - (n % 3 ? 0 : 1), left);
	if (n !== 200) left -= calls;
	addRun(n % 3 ? "intake" : "application", "r" + n, today(n / 343), { calls: n === 342 ? calls + left : calls });
}`);
	try {
		const url = bench.start();
		await page.addInitScript(() => {
			new MutationObserver((_, watching) => {
				if (!document.querySelector('[data-testid="call-row"]')) return;
				watching.disconnect();
				requestAnimationFrame(() =>
					setTimeout(() => performance.mark("rows drawn")),
				);
			}).observe(document, { childList: true, subtree: true });
		});
		for (const viewport of [
			{ width: 1920, height: 950 },
			{ width: 1536, height: 730 },
		]) {
			await page.setViewportSize(viewport);
			await page.goto("about:blank");
			await page.goto(`${url}#runs?tool=calls&when=today`);
			const facts = page.locator('[data-component="range-facts"]');
			await expect(facts).toContainText("342 runs");
			await expect(facts).toContainText("1,474 model calls");
			const drawnMs = await page.evaluate(() => {
				const answer = performance
					.getEntriesByType("resource")
					.find(({ name }) =>
						name.includes("/api/range/calls"),
					) as PerformanceResourceTiming;
				const [drawn] = performance.getEntriesByName("rows drawn");
				return (drawn?.startTime ?? Number.NaN) - answer.responseEnd;
			});
			expect(drawnMs).toBeLessThan(DRAWN_WITHIN_MS);
			expect(await page.getByTestId("call-row").count()).toBeLessThan(120);

			const { middle, top } = await page
				.locator(".run-rows")
				.evaluate(async (list) => {
					const frames: number[] = [];
					let last = performance.now();
					while (list.scrollTop > 0) {
						list.scrollTop -= 400;
						await new Promise(requestAnimationFrame);
						frames.push(performance.now() - last);
						last = performance.now();
					}
					frames.sort((one, other) => one - other);
					return {
						middle: frames[Math.floor(frames.length / 2)] ?? 0,
						top: list.scrollTop,
					};
				});
			expect(top).toBe(0);
			expect(middle).toBeLessThan(FRAME_MS);
			await expect(page.locator('[data-run="intake/r1"]')).toBeInViewport();
		}
	} finally {
		bench.stop();
	}
});
