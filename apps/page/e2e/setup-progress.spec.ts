import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ExperimentsOverview } from "@graph-bench/contracts";
import { expect, test } from "@playwright/test";
import { experiment, setupAt } from "../src/experiment/experiment.fixture";

// Setup shown on the page (prototype setup-progress): the experiments overview with an experiment `start --dry-run` checked,
// at the two sizes that decide, in both themes: nothing goes sideways, and the draft opens and closes by the keyboard alone (Enter, then Esc), the
// focus back on its line; the list is read as it opens and at each return, never live. The instance runs under a scratch HOME; its experiments answer is stood in for.
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");

// scrollbars drawn, as a person sees them: Chromium headless hides them, and the room they take
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const overview: ExperimentsOverview = {
	experiments: [],
	setups: [setupAt(2)],
};

test("an experiment's draft, at 1920 and 1536, light and dark", async ({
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
		await expect(line).toContainText("next: the person's yes to a budget");
		await expect(steps).toHaveCount(0);
		await expect(line).toHaveAttribute("data-component", "ExperimentLine");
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
								.getByTestId("experiments-screen")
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
				// by the keyboard alone: the draft opens at its own address, Esc goes back to its line
				await line.focus();
				await page.keyboard.press("Enter");
				await expect(steps, at).toBeVisible();
				await expect(page).toHaveURL(/#setup:experiments\/intake\.yaml$/);
				await expect(steps).toContainText("your yes to a budget");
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

test("SH-12: the list left open follows what goes on, one read at a time; an experiment open too", async ({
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
		// slower than the stream: a read asked while one is under way waits for it
		let [reads, atOnce, mostAtOnce] = [0, 0, 0];
		let shown = experiment;
		await page.route("**/api/experiments", async (route) => {
			reads++;
			mostAtOnce = Math.max(mostAtOnce, ++atOnce);
			await new Promise((next) => setTimeout(next, 700));
			atOnce--;
			await route.fulfill({ json: { ...overview, experiments: [shown] } });
		});
		await page.goto(`${opened.data.url}#experiments`);
		const line = page.getByTestId("experiment-line-1");
		await expect(line).not.toContainText("changed meanwhile");
		shown = { ...experiment, question: "changed meanwhile" };
		await expect(line).toContainText("changed meanwhile");
		await line.click();
		await expect(page.getByTestId("experiment-page")).toBeVisible();
		const readsOpened = reads;
		await expect
			.poll(() => reads, { timeout: 20_000 })
			.toBeGreaterThan(readsOpened + 2);
		expect(mostAtOnce).toBe(1);
	} finally {
		await page.unrouteAll({ behavior: "ignoreErrors" });
		gbench("--stop");
	}
});
