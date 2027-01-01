import { expect, type Page, test } from "@playwright/test";
import type { ExperimentsWhole } from "../src/experiment/experiment.fixture";
import { overview } from "./experiment-moments";
import { openedOn, pictureOf, VIEWPORTS } from "./moments-page";

// An experiment, a version and a pair opened by their own addresses while the list of experiments is still being worked out
// (seconds, the bench just started on months of work): each is drawn from its own answers, and nothing of it moves as the
// list comes in. The instance runs under a scratch HOME; its experiments answers are stood in for.

const LISTED = "**/api/experiments-listed";
const LIST_AFTER_MS = 3_000;

/** Experiment 1 over, so that the newer one is said on it once the list is in. */
const firstEnded = (answer: string): string => {
	const { experiments, ...overview } = JSON.parse(
		answer,
	) as Partial<ExperimentsWhole>;
	// a comparison's answer
	if (!experiments) return answer;
	return JSON.stringify({
		...overview,
		experiments: experiments.map((each) =>
			each.n === 1
				? { ...each, phase: "ended", ended: "finished", now: undefined }
				: each,
		),
	});
};

/** Where each part of the page stands. */
const placesOf = (page: Page) =>
	page.evaluate(() =>
		[
			...document.querySelectorAll(
				".xp [data-component], .xp [data-pair], .xp [data-case]",
			),
		].map((each) => {
			const { left, top, width, height } = each.getBoundingClientRect();
			const { component, pair, case: of } = (each as HTMLElement).dataset;
			return `${component ?? pair ?? of}: ${[left, top, width, height].map(Math.round).join(" ")}`;
		}),
	);

test("an experiment, a version and a pair opened by their addresses are drawn before the list is in, and stay where they are as it comes", async ({
	page,
}) => {
	test.setTimeout(120_000);
	await openedOn(
		page,
		async (url) => {
			let isListIn = false;
			await page.route(LISTED, async (route) => {
				await new Promise((done) => setTimeout(done, LIST_AFTER_MS));
				isListIn = true;
				await route.fallback();
			});
			const firstCase = page
				.getByTestId("panel-version")
				.locator("[data-pair]")
				.first();
			const opened = [
				["experiment", "exp:1", page.getByTestId("version-v3")],
				["version", "exp:1/v3", firstCase],
				[
					"pair",
					"exp:1/compare:13/p6",
					page.locator('[data-component="AtlasPair"]'),
				],
			] as const;
			await page.setViewportSize(VIEWPORTS[0] as (typeof VIEWPORTS)[number]);
			for (const colorScheme of ["light", "dark"] as const) {
				await page.emulateMedia({ colorScheme });
				for (const [name, address, shown] of opened) {
					await page.goto("about:blank");
					isListIn = false;
					await page.goto(`${url}#${address}`);
					await expect(shown, name).toBeVisible({ timeout: LIST_AFTER_MS });
					await page.waitForLoadState("load");
					await page.evaluate(() => document.fonts.ready);
					await page.screenshot({
						path: pictureOf(`${name}-before-list-${colorScheme}`),
					});
					const before = await placesOf(page);
					expect(isListIn, `${name}, drawn before the list`).toBe(false);
					await expect(page.getByTestId("experiment-opened")).toBeVisible();
					expect(await placesOf(page), name).toEqual(before);
					await page.screenshot({
						path: pictureOf(`${name}-after-list-${colorScheme}`),
					});
				}
			}
		},
		firstEnded,
	);
});

test("before the list is in, an experiment that is not there, and a comparison named under another's, wait for it to say so", async ({
	page,
}) => {
	await openedOn(page, async (url) => {
		const loading = page.getByTestId("overview-loading");
		await page.route(LISTED, async (route) => {
			await expect(loading).toBeVisible();
			await new Promise((done) => setTimeout(done, 500));
			await expect(loading).toBeVisible();
			await route.fallback();
		});
		await page.goto(`${url}#exp:77`);
		await expect(page.getByTestId("experiment-missing")).toContainText(
			"Experiment 77 is no longer in the records",
		);
		await page.goto("about:blank");
		// comparison 21 is experiment 2's
		await page.goto(`${url}#exp:1/compare:21`);
		const itsExperiment = overview.experiments.find(({ n }) => n === 2);
		await expect(
			page.locator('[data-component="Crumbs"] button').nth(1),
		).toHaveText(itsExperiment?.question ?? "");
	});
});

test("a list that fails holds nothing of an experiment or a version opened by its address", async ({
	page,
}) => {
	await openedOn(page, async (url) => {
		let failed = 0;
		await page.route(LISTED, async (route) => {
			failed++;
			await route.fulfill({ status: 500, body: "no list" });
		});
		const firstCase = page
			.getByTestId("panel-version")
			.locator("[data-pair]")
			.first();
		for (const [address, shown] of [
			["exp:1", page.getByTestId("version-v3")],
			["exp:1/v3", firstCase],
		] as const) {
			await page.goto("about:blank");
			const before = failed;
			await page.goto(`${url}#${address}`);
			await expect(shown, address).toBeVisible();
			await expect.poll(() => failed - before).toBeGreaterThan(0);
			// the failure said, if anywhere, has had its time to replace what is drawn
			await page.waitForTimeout(1_000);
			await expect(shown, address).toBeVisible();
			await page.screenshot({
				path: pictureOf(`${address.replace(/\W/g, "-")}-list-failing`),
			});
		}
	});
});
