import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ExperimentsOverview } from "@graph-bench/contracts";
import { expect, test } from "@playwright/test";
import {
	experiment,
	poolAt,
	setupAt,
} from "../src/experiment/experiment.fixture";

// Setup shown on the page (prototype setup-progress): the experiments overview with the recorded cases and an experiment
// `start --check` checked, at the two sizes that decide, in both themes: nothing goes sideways, the two lists end at one
// right edge, the graphs that hold cases first, and the draft opens and closes by the keyboard alone (Enter, then Esc), the
// focus back on its line; the list is read as it opens and at each return, never live. The instance runs under a scratch HOME; its experiments answer is stood in for.
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");

// scrollbars drawn, as a person sees them: Chromium headless hides them, and the room they take
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const overview: ExperimentsOverview = {
	experiments: [],
	// served with one that holds nothing first: it is listed last
	pool: [
		{
			graph: "empty_one",
			kept: 0,
			from: { app: 0, server: 0 },
			tags: {},
			stale: 0,
		},
		...poolAt(14),
	],
	setups: [setupAt(3)],
};

test("the recorded cases and a checked experiment's setup, at 1920 and 1536, light and dark", async ({
	page,
}) => {
	let shown = overview;
	const home = mkdtempSync(join(tmpdir(), "gbench-setup-progress-"));
	// a project folder below the scratch home: the home itself is no project (T15)
	const project = join(home, "project");
	mkdirSync(project);
	const gbench = (...args: string[]) =>
		spawnSync("bun", [entry, ...args], {
			cwd: project,
			windowsHide: true,
			env: {
				...process.env,
				HOME: home,
				USERPROFILE: home,
				GBENCH_NO_HUB: "1",
				GBENCH_NO_DISCOVER: "1",
			},
			encoding: "utf8",
			timeout: 45_000,
		});
	try {
		const opened = JSON.parse(gbench("--json").stdout) as {
			data: { url: string };
		};
		await page.route("**/api/live", (route) =>
			route.fulfill({
				contentType: "text/event-stream",
				body: 'retry: 600000\ndata: {"seq":1}\n\n',
			}),
		);
		await page.route("**/api/activity*", (route) =>
			route.fulfill({ json: [] }),
		);
		await page.route("**/api/experiments", (route) =>
			route.fulfill({ json: shown }),
		);
		await page.goto(opened.data.url);
		await page.getByTestId("experiments-entry").click();
		const line = page.getByTestId("setup-line");
		const steps = page.locator('[data-component="SetupSteps"]');
		await expect(page.getByTestId("case-pool")).toBeVisible();
		await expect(line).toContainText("next: the person's yes to a budget");
		await expect(steps).toHaveCount(0);
		await expect(line).toHaveAttribute("data-component", "ExperimentLine");
		await expect(
			page.locator('[data-component="CasePoolGrid"] [data-line]'),
		).toHaveText([/^intake/, /^application/, /^profile_reading/, /^empty_one/]);

		for (const colorScheme of ["light", "dark"] as const)
			for (const viewport of [
				{ width: 1920, height: 950 },
				{ width: 1536, height: 730 },
			]) {
				await page.emulateMedia({ colorScheme });
				await page.setViewportSize(viewport);
				const at = `${viewport.width} ${colorScheme}`;
				// the grids fit again on the frame after the window's own
				await expect
					.poll(
						() =>
							page
								.getByTestId("experiments-overview")
								.evaluate((overviewBox) =>
									[overviewBox, ...overviewBox.querySelectorAll(".dg")]
										.filter((box) => box.scrollWidth > box.clientWidth + 1)
										.map(
											(box) => box.getAttribute("data-component") ?? "overview",
										),
								),
						{ message: at },
					)
					.toEqual([]);
				// one width: the recorded cases end where the experiments do
				const ends = await page.evaluate(() => {
					const rightOf = (selector: string) =>
						Math.round(
							document.querySelector(selector)?.getBoundingClientRect().right ??
								Number.NaN,
						);
					return {
						experiments: rightOf('[data-component="ProjectList"]'),
						pool: rightOf('[data-component="CasePoolGrid"]'),
					};
				});
				expect(ends.pool, at).toBe(ends.experiments);
				// a graph's tags under its line, closed again by Esc, the focus kept on it
				const intake = page.getByTestId("pool-row-intake");
				await intake.focus();
				await page.keyboard.press("Enter");
				await expect(
					page.locator('[data-component="PoolDetail"]'),
					at,
				).toContainText("partial 9");
				await page.keyboard.press("Escape");
				await expect(page.locator('[data-component="PoolDetail"]')).toHaveCount(
					0,
				);
				await expect(intake).toBeFocused();
				// by the keyboard alone: the draft opens at its own address, Esc goes back to its line
				await line.focus();
				await page.keyboard.press("Enter");
				await expect(steps, at).toBeVisible();
				await expect(page).toHaveURL(/#setup:experiments\/intake\.yaml$/);
				await expect(page.locator('[data-component="CaseMix"]')).toContainText(
					"0 picked of 0 recorded · 8 short",
				);
				await expect(
					page.locator('[data-component="Crumbs"] [aria-current="page"]'),
				).toBeFocused();
				await page.keyboard.press("Escape");
				await expect(steps, at).toHaveCount(0);
				await expect(line).toBeFocused();
			}
		// at its address: a reload keeps it, Back leaves it for the list
		await line.click();
		await expect(steps).toBeVisible();
		await expect(page).toHaveURL(/#setup:/);
		await page.reload();
		await expect(steps).toBeVisible();
		await page.goBack();
		await expect(line).toBeVisible();
		// started meanwhile: its line opens nothing that is gone, the list is there again without it
		shown = { ...overview, setups: [] };
		await line.click();
		await expect(page.getByTestId("overview-empty")).toBeVisible();
		await expect(page).toHaveURL(/#experiments$/);
	} finally {
		await page.unrouteAll({ behavior: "ignoreErrors" });
		gbench("--stop");
	}
});

test("the list is read as it opens and at each return to it, never at a live seq; an experiment still is", async ({
	page,
}) => {
	test.setTimeout(90_000);
	const home = mkdtempSync(join(tmpdir(), "gbench-list-reads-"));
	const project = join(home, "project");
	mkdirSync(project);
	const gbench = (...args: string[]) =>
		spawnSync("bun", [entry, ...args], {
			cwd: project,
			windowsHide: true,
			env: {
				...process.env,
				HOME: home,
				USERPROFILE: home,
				GBENCH_NO_HUB: "1",
				GBENCH_NO_DISCOVER: "1",
			},
			encoding: "utf8",
			timeout: 45_000,
		});
	try {
		const opened = JSON.parse(gbench("--json").stdout) as {
			data: { url: string };
		};
		// a live seq more each 300 ms: each stream answers one and ends
		let seq = 0;
		await page.route("**/api/live", (route) =>
			route.fulfill({
				contentType: "text/event-stream",
				body: `retry: 300\ndata: {"seq":${++seq}}\n\n`,
			}),
		);
		let reads = 0;
		await page.route("**/api/experiments", (route) => {
			reads++;
			return route.fulfill({
				json: { ...overview, experiments: [experiment] },
			});
		});
		await page.goto(`${opened.data.url}#experiments`);
		await expect(page.getByTestId("experiment-line-1")).toBeVisible();
		await page.waitForTimeout(500);
		const [readsAtRest, seqAtRest] = [reads, seq];
		await expect
			.poll(() => seq, { timeout: 20_000 })
			.toBeGreaterThan(seqAtRest + 2);
		expect(reads).toBe(readsAtRest);
		await page.getByTestId("experiment-line-1").click();
		await expect(page.getByTestId("experiment-page")).toBeVisible();
		// once as it opens, then at each live seq
		await expect
			.poll(() => reads, { timeout: 20_000 })
			.toBeGreaterThan(readsAtRest + 2);
		await page.locator('[data-component="Crumbs"] button').first().click();
		await expect(page.getByTestId("experiment-line-1")).toBeVisible();
		await page.waitForTimeout(500);
		const [readsBack, seqBack] = [reads, seq];
		await expect
			.poll(() => seq, { timeout: 20_000 })
			.toBeGreaterThan(seqBack + 2);
		expect(reads).toBe(readsBack);
	} finally {
		await page.unrouteAll({ behavior: "ignoreErrors" });
		gbench("--stop");
	}
});
