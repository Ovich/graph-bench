import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { momentAnswerOf } from "./experiment-moments";

// An experiment at each of its moments (runs-cases-waves#D1, #D8, #D13), at the two sizes that decide, light and dark:
// nothing cut, nothing sideways; before a version its conversations and the original's answers, then a version's result and
// its first case in sight. The instance runs under a scratch HOME; its experiments answers are stood in for.
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");

// scrollbars drawn, as a person sees them: Chromium headless hides them, and the room they take
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

async function openedOn(page: Page, visit: (url: string) => Promise<void>) {
	const home = mkdtempSync(join(tmpdir(), "gbench-moments-"));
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
				GBENCH_HOME: join(home, "bench-home"),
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
		await page.route(/\/api\/(experiments|comparisons)/, (route) => {
			const answer = momentAnswerOf(new URL(route.request().url()).pathname);
			return answer
				? route.fulfill({ json: answer })
				: route.fulfill({ status: 404, json: { error: "not found" } });
		});
		await visit(opened.data.url);
	} finally {
		await page.unrouteAll({ behavior: "ignoreErrors" });
		gbench("--stop");
	}
}

/** What the page cuts or scrolls sideways: its boxes that scroll, and its words wider than their cell with no way to read them whole. */
const overOf = (page: Page) =>
	page.evaluate(() => {
		const nameOf = (box: Element) =>
			`${box.closest("[data-component]")?.getAttribute("data-component")}: ${box.className} ${box.textContent?.slice(0, 40)}`;
		const over = (box: Element) => box.scrollWidth > box.clientWidth + 1;
		return [
			...(over(document.documentElement) ? ["the page"] : []),
			...[...document.querySelectorAll(".dg, .plist, [data-pane], .xp-list")]
				.filter(over)
				.map(nameOf),
			...[
				...document.querySelectorAll(
					'[data-component="VersionList"] .dg-row > *, [data-component="CriterionGrid"] .dg-row > *, [data-component="CasesIn"] .dg-row > *',
				),
			]
				.filter(over)
				.map(nameOf),
		];
	});

const VIEWPORTS = [
	{ width: 1920, height: 950 },
	{ width: 1536, height: 730 },
];

test("each moment at 1920 and 1536, light and dark: nothing cut, nothing sideways, a version's result and its first case in sight", async ({
	page,
}) => {
	test.setTimeout(150_000);
	await openedOn(page, async (url) => {
		const firstCase = page
			.getByTestId("panel-version")
			.locator("[data-pair]")
			.first();
		const results = page
			.getByTestId("panel-version")
			.locator('[data-component="CriterionGrid"]');
		const answers = page.locator('[data-component="OriginalAnswers"]');
		const moments = [
			["list", "#experiments", page.getByTestId("experiment-line-1")],
			["nothing-recorded", "#exp:8", page.getByTestId("experiment-page")],
			["none-a-case", "#exp:9", page.getByTestId("experiment-page")],
			["coming-in", "#exp:7", page.getByTestId("coming-case").first()],
			["answers", "#exp:7/original/p1", answers],
			["under-six-list", "#exp:2", page.getByTestId("version-v1")],
			["under-six", "#exp:2/v1", firstCase],
			["from-six-list", "#exp:1", page.getByTestId("version-v3")],
			["from-six", "#exp:1/v3", firstCase],
			["replaying", "#exp:1/v4", firstCase],
			["confirmation", "#exp:1/compare:14", firstCase],
			["stopped", "#exp:2/v2", firstCase],
			["original", "#exp:1/original", firstCase],
			[
				"pair",
				"#exp:1/compare:13/p6",
				page.locator('[data-component="AtlasPair"]'),
			],
		] as const;
		for (const colorScheme of ["light", "dark"] as const)
			for (const viewport of VIEWPORTS) {
				await page.emulateMedia({ colorScheme });
				await page.setViewportSize(viewport);
				for (const [moment, address, shown] of moments) {
					await page.goto(`${url}${address}`);
					const at = `${moment} ${viewport.width} ${colorScheme}`;
					await expect(shown, at).toBeVisible();
					await expect(shown, at).toBeInViewport({ ratio: 0.9 });
					if (shown === firstCase)
						await expect(results, at).toBeInViewport({ ratio: 1 });
					// the grids fit again on the frame after the window's own
					await expect.poll(() => overOf(page), { message: at }).toEqual([]);
					if (moment === "from-six" && viewport.width === 1920)
						expect(
							await page
								.locator('[data-component="VersionList"] .dg-head .term')
								.evaluate((head) => head.getBoundingClientRect().height),
							`${at}: the interval's name on one line`,
						).toBeLessThan(24);
					await page.screenshot({
						path: test
							.info()
							.outputPath(`${moment}-${viewport.width}-${colorScheme}.png`),
					});
				}
			}
	});
});

test("before a version: a conversation's replays open what the original answered, by the keyboard too, Esc back to its line", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await openedOn(page, async (url) => {
		await page.goto(`${url}#experiments`);
		await expect(page.getByTestId("experiment-line-7")).toBeVisible();
		await expect(page.getByText("Recorded cases")).toHaveCount(0);
		await page.goto(`${url}#exp:7`);
		await expect(page.locator('[data-component="VersionList"]')).toHaveCount(0);
		await expect(page.getByTestId("coming-case")).toHaveCount(3);
		const replays = page.locator('button[data-line="t1"]');
		await replays.focus();
		await page.keyboard.press("Enter");
		const answers = page.locator('[data-component="OriginalAnswers"]');
		await expect(answers).toContainText("(original, p1)");
		await expect(page).toHaveURL(/#exp:7\/original\/p1$/);
		await page.keyboard.press("Escape");
		await expect(answers).toHaveCount(0);
		await expect(replays).toBeFocused();
	});
});

test("the original judged against itself: a band and a segment a wave, two replays a row with the judges' answers, then the one left over; a case opens on all three", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await openedOn(page, async (url) => {
		await page.setViewportSize({ width: 1536, height: 730 });
		await page.goto(`${url}#exp:1/original`);
		const panel = page.getByTestId("panel-version");
		const bands = panel.locator('[data-component="WaveBand"]');
		await expect(bands).toHaveText(["Wave 1", "Wave 2"]);
		const segments = panel.locator('[data-component="WaveSegments"]');
		await expect(segments).toHaveCount(2);
		await expect(panel.locator('[data-pair="p1"]')).toHaveText(
			/^1 · 2one✓ → [✓✕]$/,
		);
		await expect(panel.locator('[data-pair="p3"]')).toHaveText("3not judged");
		await expect(panel.locator(".xp-case-head .delta .term")).toHaveCount(8);
		await expect(
			panel.locator(".xp-count, .xp-zero"),
			"no count of better or worse against itself",
		).toHaveCount(0);
		await segments
			.last()
			.getByRole("button", { name: /^Wave 2/ })
			.click();
		await expect(bands.last()).toBeFocused();
		await expect(bands.last()).toBeInViewport();
		// one open before it was judged with the first
		await page.goto(`${url}#exp:1/original/p2`);
		const sides = page.locator(
			'[data-component="OriginalAnswers"] [data-component="PairSide"]',
		);
		await expect(sides).toHaveCount(3);
		await expect(sides).toContainText(["replay 1", "replay 2", "replay 3"]);
		await expect(sides.nth(1)).toContainText("(original, p2)");
	});
});

test("under six conversations a press on a count shows the cases that have such a replay, the picked one never in it; the original's row opens on its cases", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await openedOn(page, async (url) => {
		await page.goto(`${url}#exp:2`);
		const row = page.getByTestId("version-v1");
		await expect(row).toContainText("7 better, 1 worse");
		await expect(
			page.locator('[data-component="NoiseBand"]'),
			"no band under six",
		).toHaveCount(0);
		await row.click();
		const panel = page.getByTestId("panel-version");
		await expect(panel.locator(".xp-case")).toHaveCount(4);
		await expect(panel.getByText("picked", { exact: true })).toHaveCount(1);
		await panel.getByRole("button", { name: "tone: 1 worse" }).click();
		await expect(panel.locator(".xp-case")).toHaveCount(1);
		await expect(panel.locator(".xp-case")).toContainText("run-043");
		await page.getByTestId("version-original").click();
		await expect(panel.locator(".xp-case")).toHaveCount(3);
		await expect(panel).toContainText("against itself");
	});
});
