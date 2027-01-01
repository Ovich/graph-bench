import { expect, type Page, test } from "@playwright/test";
import { firstMoment } from "../src/experiment/first-moments.fixture";
import { VIEWPORTS } from "./moments-page";
import { recordedBench } from "./recorded-bench";

// What names a run, a thread or a step from elsewhere: a thread's id, a case's run, a long step's name where room is short.
test("threads whose ids begin alike are told apart, and one opens by its address", async ({
	page,
}) => {
	const bench = recordedBench("gbench-e2e-thread-");
	bench.seed(`addRun("intake", "r1", today(0.2), { thread: "upB-thread-0" });
addRun("intake", "r2", today(0.4), { thread: "upB-thread-1" });
addRun("intake", "r3", today(0.6), { thread: "upB-thread-1" });
addRun("intake", "r4", new Date(Date.parse(today(0.6)) - 3 * 86_400_000).toISOString(), { thread: "old-thread" });`);
	try {
		await page.setViewportSize({ width: 1536, height: 730 });
		await page.goto(`${bench.start()}#runs?tool=calls&when=today`);
		const words = page.getByTestId("run-thread");
		await expect(words).toHaveCount(3);
		expect(new Set(await words.allTextContents()).size).toBe(2);

		const typed = async (address: string) => {
			await page.getByTestId("address-bar").click();
			await page.getByTestId("address-input").fill(address);
			await page.keyboard.press("Enter");
		};
		const runs = page.getByTestId("run-divider");
		await typed("intake/thread:upB-thread-1");
		await expect(runs).toHaveCount(2);
		await expect(page.getByTestId("thread-chip")).toContainText("thread-1");
		// of another day
		await typed("intake/thread:old-thread");
		await expect(runs).toHaveCount(1);
		await expect(runs).toContainText("intake/r4");
		await typed("intake/thread:none");
		await expect(page.locator("body")).toContainText(
			"no thread none in intake",
		);
		await expect(runs).toHaveCount(1);
	} finally {
		bench.stop();
	}
});

test("a case says the run it is an input of, and pressed, that run is opened in Runs", async ({
	page,
}) => {
	const bench = recordedBench("gbench-e2e-case-run-");
	bench.seed(
		`for (const n of [4, 5, 6, 7, 8]) addRun("support", "r" + n, today(n / 10));`,
	);
	const { overview, detail } = firstMoment("budget");
	try {
		await page.route(/\/api\/(experiments|comparisons)/, (route) => {
			const { pathname } = new URL(route.request().url());
			return route.fulfill({
				json:
					pathname === "/api/experiments-listed"
						? overview
						: pathname === "/api/experiments/1"
							? overview.experiments.find(({ n }) => n === 1)
							: detail,
			});
		});
		const url = bench.start();
		for (const viewport of VIEWPORTS) {
			await page.setViewportSize(viewport);
			await page.goto("about:blank");
			await page.goto(`${url}#exp:1`);
			const run = page.locator('[data-component="CaseRun"]').first();
			await expect(run).toBeInViewport();
			const address = ((await run.getAttribute("href")) ?? "").slice(1);
			await expect(run).toHaveText(`run ${address.split("/").at(-1)}`);
			await run.click();
			await expect(page.getByTestId("address-bar")).toContainText(address);
			await expect(page.locator(`[data-run="${address}"]`)).toBeInViewport();
		}
	} finally {
		bench.stop();
	}
});

/** The names whose beginning is not in view. */
const headless = (page: Page) =>
	page.locator(".namecell .name-start").evaluateAll((all) =>
		all
			.filter((each) => {
				const cell = each.closest(".namecell")?.getBoundingClientRect();
				const { left, width } = each.getBoundingClientRect();
				return !cell || left < cell.left - 1 || width < 60;
			})
			.map((each) => each.textContent),
	);

test("beside the pane a long step's name keeps its beginning, its parents give way first", async ({
	page,
}) => {
	const bench = recordedBench("gbench-e2e-names-");
	bench.seed(`const names = [["profile_reading_gatherer", "highlights_restyled"], ["offer_phase", "judge_requirements"], ["profile_reading_gatherer", "entry_written_again_and_again_later"]];
addRun("intake", "r1", today(0.4), { calls: 0, startedBy: "graph-bench", byBench: true });
names.forEach((path, at) => records.calls.add({ graphId: "intake", name: "r1" }, { kind: "model", n: at + 1, node: path.at(-1), path, step: at + 1, model: "claude-haiku-5-5",
	context: [{ role: "system", parts: [{ type: "text", text: "You are " + path, ...(at < 2 ? { cacheControl: { type: "ephemeral", ttl: "5m" } } : {}) }] }], response: [{ type: "text", text: "answer" }],
	usage: { input_tokens: 9100, output_tokens: 50, input_token_details: { cache_creation: at < 2 ? 9000 : 0, cache_read: 0 } }, sentMs: at * 1000, firstContentMs: at * 1000 + 300, endedMs: at * 1000 + 900, state: "ended", source: "live" }));`);
	try {
		const url = bench.start();
		for (const viewport of VIEWPORTS)
			for (const view of ["cache", "calls", "cost"]) {
				await page.setViewportSize(viewport);
				await page.goto("about:blank");
				await page.goto(`${url}#intake/r1/0002?tool=${view}&when=today`);
				await expect(page.locator(".namecell .name-start")).toHaveCount(3);
				expect(await headless(page), `${view} ${viewport.width}`).toEqual([]);
			}
	} finally {
		bench.stop();
	}
});
