import { expect, test } from "@playwright/test";
import { firstMoment } from "../src/experiment/first-moments.fixture";
import { recordedBench } from "./recorded-bench";

const READ_AFTER_MS = 400;

test("Enter on an experiment's row: the keyboard is given once, to where one is on the page that stays, its ring shown, never to the head of one still being read (D1-4)", async ({
	page,
}) => {
	const bench = recordedBench("gbench-e2e-keyboard-");
	bench.seed("");
	const { overview, detail } = firstMoment("budget");
	const whole = overview.experiments.find(({ n }) => n === 1);
	try {
		await page.route(/\/api\/(experiments|comparisons)/, async (route) => {
			const { pathname } = new URL(route.request().url());
			if (pathname === "/api/experiments-listed")
				return route.fulfill({ json: overview });
			if (pathname !== "/api/experiments/1")
				return route.fulfill({ json: detail });
			await new Promise((done) => setTimeout(done, READ_AFTER_MS));
			return route.fulfill({ json: whole });
		});
		await page.goto(`${bench.start()}#experiments`);
		await page.getByTestId("experiment-line-1").focus();
		const here = '[data-component="Crumbs"] [aria-current="page"]';
		await page.evaluate((at) => {
			const given: (string | undefined)[] = [];
			document.addEventListener("focusin", ({ target }) => {
				const on = target as HTMLElement;
				if (on.matches(at) && on.matches(":focus-visible"))
					given.push(on.closest<HTMLElement>(".xp")?.dataset.testid);
			});
			Object.assign(window, { given });
		}, here);
		await page.keyboard.press("Enter");
		await expect(page.getByTestId("experiment-opening")).toBeVisible();
		await expect(page.locator(here)).toBeFocused();
		await expect(page.getByTestId("experiment-page")).toBeVisible();
		expect(
			await page.evaluate(
				() => (window as unknown as { given: string[] }).given,
			),
		).toEqual(["experiment-page"]);
	} finally {
		await page.unrouteAll({ behavior: "ignoreErrors" });
		bench.stop();
	}
});
