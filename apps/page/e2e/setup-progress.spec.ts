import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ExperimentsOverview } from "@graph-bench/contracts";
import { expect, test } from "@playwright/test";
import { poolAt, setupAt } from "../src/experiment/experiment.fixture";

// Setup shown on the page (prototype setup-progress): the experiments overview with the cases kept and an experiment
// `start --check` checked, at the two sizes that decide, in both themes: nothing goes sideways, the two lists end at one
// right edge, the graphs that hold cases first, and its steps open and close by the keyboard alone (Enter, then Esc), the
// focus staying on its line. The instance runs under a scratch HOME; its experiments answer is stood in for.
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

test("the cases kept and a checked experiment's setup, at 1920 and 1536, light and dark", async ({
	page,
}) => {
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
			route.fulfill({ json: overview }),
		);
		await page.goto(opened.data.url);
		await page.getByTestId("experiments-entry").click();
		const line = page.getByTestId("setup-line");
		const steps = page.locator('[data-component="SetupSteps"]');
		await expect(page.getByTestId("case-pool")).toBeVisible();
		await expect(line).toContainText("setup 3 of 4");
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
				// by the keyboard alone: open, the focus kept on the line, then closed again
				await line.focus();
				await page.keyboard.press("Enter");
				await expect(steps, at).toBeVisible();
				await expect(page.locator('[data-component="CaseMix"]')).toContainText(
					"0 of 8",
				);
				await expect(line).toHaveAttribute("aria-expanded", "true");
				await expect(line).toBeFocused();
				const sideways = await page
					.getByTestId("experiments-overview")
					.evaluate((overviewBox) =>
						[overviewBox, ...overviewBox.querySelectorAll(".dg")]
							.filter((box) => box.scrollWidth > box.clientWidth + 1)
							.map((box) => box.getAttribute("data-component") ?? "overview"),
					);
				expect(sideways, at).toEqual([]);
				// one width: the cases kept end where the experiments do, Last kept at that end
				const ends = await page.evaluate(() => {
					const rightOf = (selector: string) =>
						Math.round(
							document.querySelector(selector)?.getBoundingClientRect().right ??
								Number.NaN,
						);
					return {
						experiments: rightOf('[data-component="ProjectList"]'),
						pool: rightOf('[data-component="CasePoolGrid"]'),
						lastKept: rightOf(
							'[data-component="CasePoolGrid"] .dg-head > :last-child',
						),
					};
				});
				expect(ends.pool, at).toBe(ends.experiments);
				expect(Math.abs(ends.lastKept - ends.pool), at).toBeLessThanOrEqual(1);
				await page.keyboard.press("Escape");
				await expect(steps, at).toHaveCount(0);
				await expect(line).toBeFocused();
				await page.keyboard.press("Enter");
				await expect(steps, at).toBeVisible();
				await page.keyboard.press("Enter");
				await expect(steps, at).toHaveCount(0);
				await expect(line).toBeFocused();
			}
	} finally {
		await page.unrouteAll({ behavior: "ignoreErrors" });
		gbench("--stop");
	}
});
