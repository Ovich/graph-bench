import { join } from "node:path";
import type { ExperimentsOverview } from "@graph-bench/contracts";
import { expect, type Page, test } from "@playwright/test";
import { drawnWide, linesOf, openedOn, overOf } from "./moments-page";
import { MOMENTS, numberOf, partAnswerOf } from "./part-of-the-cases";

// A version tried on part of the cases, at each moment of the drawing and at the results it doesn't show, at the two sizes
// that decide, light and dark (runs-cases-waves#D37, #D35, #D38, #D39). The answers are stood in for.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });
test.beforeEach(({ page }) => drawnWide(page));

const VIEWPORTS = [
	{ width: 1920, height: 950 },
	{ width: 1536, height: 730 },
];

const opened = (page: Page, visit: (url: string) => Promise<void>) =>
	openedOn(page, visit, undefined, partAnswerOf);
const panelOf = (page: Page) => page.getByTestId("panel-version");
const numbersOf = (page: Page) =>
	panelOf(page).locator('[data-line="says the date"] .xp-count');

/** What the head's line says at each moment. */
const SAID: Record<keyof typeof MOMENTS, RegExp> = {
	apart: /^Judging v1: 0 of 6 replaysfor \d+:\d\d$/,
	one: /^Judging v1: 3 of 6 replaysfor \d+:\d\d$/,
	none: /^Done: v2 against v1 on 8 of 12 cases, (the same on \d criteri(on|a), )?can't tell( on \d)?\.Go to the next version, or run v2 on the other 4 cases\./,
	reading: /^v3 has started: 1 of 6 replaysfor \d+:\d\dgo to v3$/,
	start: /^Replaying v1 on 2 of 12 cases: 3 of 6 replaysfor \d+:\d\d$/,
	first:
		/^Done: v1 on 2 of 12 cases, (the same on \d criteri(on|a), )?can't tell( on \d)?\.10 cases not tried yet\./,
	more: /^Replaying v1 on six more cases: 7 of 18 replaysfor \d+:\d\d$/,
	eight: /^Done: v1 is better, on 8 of 12 cases\.4 cases not tried yet\./,
	two: /^Done: v2 on 2 of 12 cases, (the same on \d criteri(on|a), )?can't tell( on \d)?\./,
	against:
		/^Done: v2 is worse than v1, on 8 of 12 cases\.Go to the next version, or run v2 on the other 4 cases\./,
	"no-gain":
		/^Done: v1 on 8 of 16 cases, (the same on \d criteri(on|a), )?can't tell( on \d)?\.Go to the next version, or run v1 on the other 8 cases\./,
	worse:
		/^Done: v1 is worse, on 8 of 16 cases\.Go to the next version, or run v1 on the other 8 cases\./,
	"not-judged":
		/^Done: v1 is better, on 8 of 16 cases\.3 cases not judged yet\. 5 cases not tried yet\./,
	all: /^Done: v1 on all 12 cases, (the same on \d criteri(on|a), )?can't tell( on \d)?\.What can come next: another version, more cases or the final check\.$/,
	named:
		/^Done: v1 on 2 of 5 cases, (the same on \d criteri(on|a), )?can't tell( on \d)?\.3 cases not tried yet\. 2 cases with no run yet\./,
	"taken-out":
		/^Done: v1 is better, on all 6 cases left in the list\.What can come next: another version, more cases or the final check\.$/,
	sixty: /^Done: v1 is better, on 23 of 60 cases\.37 cases not tried yet\./,
};

/** The results' heads each on one line, how many cases they rest on among them, unless each row says its own. */
async function expectHeadsInOneLine(page: Page, at: string, isApart = false) {
	const heads = panelOf(page).locator(
		'[data-component="CriterionGrid"] .dg-head > span',
	);
	await expect(
		heads.filter({ hasText: / on \d+ of \d+ cases/ }),
		at,
	).toHaveCount(isApart ? 0 : 1);
	for (const head of await heads.all())
		await expect.poll(() => linesOf(head), { message: at }).toBe(1);
}

test("each moment at 1920 and 1536, light and dark: its line, nothing cut, nothing sideways, a square a case", async ({
	page,
}) => {
	test.setTimeout(110_000);
	await opened(page, async (url) => {
		for (const viewport of VIEWPORTS) {
			await page.setViewportSize(viewport);
			for (const [moment, { cases, named }] of Object.entries(MOMENTS)) {
				const at = `${moment} ${viewport.width}`;
				await page.goto(
					`${url}#exp:${numberOf(moment)}/${["against", "none"].includes(moment) ? "v2" : "v1"}`,
				);
				await expect(
					panelOf(page).locator("[data-pair]").first(),
					at,
				).toBeAttached();
				await expect(page.getByTestId("now-line"), at).toHaveText(
					SAID[moment] ?? "",
				);
				await expect(
					panelOf(page).locator('[data-component="CaseCover"] i'),
					at,
				).toHaveCount(named?.length ?? cases);
				await expect.poll(() => overOf(page), { message: at }).toEqual([]);
				await expectHeadsInOneLine(page, at, moment === "apart");
				for (const colorScheme of ["light", "dark"] as const) {
					await page.emulateMedia({ colorScheme });
					await page.screenshot({
						path: join(
							process.env.GBENCH_PICTURES ?? test.info().outputPath(),
							`${moment}-${viewport.width}-${colorScheme}.png`,
						),
					});
				}
			}
			const open = `sixty, a pair open ${viewport.width}`;
			await page.goto(`${url}#exp:${numberOf("sixty")}/v1/p1`);
			await expect(page.getByTestId("panel-case"), open).toBeVisible();
			await expectHeadsInOneLine(page, open);
		}
	});
});

test("judged on an earlier rubric, the table keeps who answers, its head on one line, at both sizes", async ({
	page,
}) => {
	const onEarlier = (answer: string) =>
		answer.replaceAll('"rubricNow":1', '"rubricNow":2');
	await openedOn(
		page,
		async (url) => {
			for (const viewport of VIEWPORTS) {
				await page.setViewportSize(viewport);
				await page.goto(`${url}#exp:${numberOf("all")}/v1`);
				const head = panelOf(page).locator(
					'[data-component="CriterionGrid"] .dg-head',
				);
				await expect(head).toContainText("Result earlier rubric");
				await expect(head).toContainText("By");
				await expectHeadsInOneLine(page, `${viewport.width}`);
				await expect.poll(() => overOf(page)).toEqual([]);
			}
		},
		onEarlier,
		partAnswerOf,
	);
});

test("while one criterion is answered before another each row says of how many replays and cases it is, in its own foot: once all are through nothing has moved", async ({
	page,
}) => {
	await opened(page, async (url) => {
		for (const viewport of VIEWPORTS) {
			await page.setViewportSize(viewport);
			const at = `${viewport.width}`;
			const grid = panelOf(page).locator('[data-component="CriterionGrid"]');
			/** Where each row, its name and its graph stand, from the grid's own top. */
			const placesOf = () =>
				grid.evaluate((box) => {
					const { top } = box.getBoundingClientRect();
					return [
						...box.querySelectorAll(
							"[data-line], [data-line] .criterion, [data-line] .interval-graph",
						),
					].map((each) => {
						const its = each.getBoundingClientRect();
						return [its.top - top, its.height, its.left, its.width].map(
							Math.round,
						);
					});
				});
			await page.goto(`${url}#exp:${numberOf("apart")}/v1`);
			const feet = grid.locator(".row-foot");
			await expect(feet, at).toHaveText([
				"3 of 6 replays",
				"on 1 of 12 cases",
				"6 replays",
				"on 2 of 12 cases",
				"0 of 6 replays",
				"on 0 of 12 cases",
				"6 replays",
				"on 2 of 12 cases",
			]);
			const outside = await feet.evaluateAll((all) =>
				all.flatMap((foot) => {
					const its = foot.getBoundingClientRect();
					const row = foot.closest("[data-line]")?.getBoundingClientRect();
					const cell = foot.closest(".dg-row > *")?.getBoundingClientRect();
					return row &&
						cell &&
						its.bottom <= row.bottom + 0.5 &&
						its.right <= cell.right + 0.5
						? []
						: [foot.textContent];
				}),
			);
			expect(outside, at).toEqual([]);
			const onWords = await feet.evaluateAll((all) =>
				all.flatMap((foot) => {
					const words = foot.parentElement?.querySelector(".criterion");
					if (!words?.textContent) return [];
					const { top, height } = words.getBoundingClientRect();
					const letters =
						top +
						height / 2 +
						Number.parseFloat(getComputedStyle(words).fontSize) / 2;
					return foot.getBoundingClientRect().top >= letters
						? []
						: [`${foot.textContent} on ${words.textContent}`];
				}),
			);
			expect(onWords, at).toEqual([]);
			const apart = await placesOf();
			await page.goto(`${url}#exp:${numberOf("first")}/v1`);
			await expect(grid.locator(".dg-head"), at).toContainText(
				"Criterion 6 replays",
			);
			await expect(feet, at).toHaveCount(0);
			expect(await placesOf(), at).toEqual(apart);
		}
	});
});

test("two picked cases, then six more: every one counts, a row adds up to the replays judged, a number opens the cases that have such a replay", async ({
	page,
}) => {
	test.setTimeout(60_000);
	await page.setViewportSize({ width: 1536, height: 730 });
	await opened(page, async (url) => {
		const head = panelOf(page).locator(
			'[data-component="CriterionGrid"] .dg-head',
		);
		await page.goto(`${url}#exp:${numberOf("first")}/v1`);
		await expect(numbersOf(page)).toHaveText(["1", "5"]);
		await expect(head).toContainText("Criterion 6 replays");
		await expect(head).toContainText("on 2 of 12 cases");
		await page.goto(`${url}#exp:${numberOf("eight")}/v1`);
		await expect(numbersOf(page)).toHaveText(["1", "10", "13"]);
		await expect(head).toContainText("Criterion 24 replays");
		await expect(head).toContainText("on 8 of 12 cases");
		await expect(panelOf(page).locator(".cases-h")).toContainText(
			"8 judged · 4 not tried by v1",
		);
		await expect(
			panelOf(page).getByText("picked", { exact: true }),
		).toHaveCount(2);
		await numbersOf(page).first().click();
		await expect(panelOf(page).locator(".xp-case")).toHaveCount(1);
		await expect(panelOf(page).locator(".xp-case .case-went")).toHaveText(
			"worse",
		);
		await numbersOf(page).first().click();
		await expect(panelOf(page).locator(".xp-case")).toHaveCount(12);
		await panelOf(page)
			.getByRole("button", { name: "4 not tried by v1" })
			.click();
		await expect(
			panelOf(page).locator('[data-component="UntriedCase"]').first(),
		).toBeInViewport();
	});
});

test("v3 starts while a pair is read: the page stays, one line says what it does and how far it is, with the way to it; no offer of v1 meanwhile", async ({
	page,
}) => {
	test.setTimeout(60_000);
	let hasStarted = false;
	const beforeV3 = (answer: string) => {
		const read = JSON.parse(answer) as Partial<ExperimentsOverview>;
		if (hasStarted || !read.experiments) return answer;
		return JSON.stringify({
			...read,
			experiments: read.experiments.map(({ stage, now, ...each }) =>
				each.n === numberOf("reading")
					? {
							...each,
							versions: each.versions.filter(({ name }) => name !== "v3"),
						}
					: { ...each, stage, now },
			),
		});
	};
	await openedOn(
		page,
		async (url) => {
			let seq = 1;
			await page.route("**/api/live", (route) =>
				route.fulfill({
					contentType: "text/event-stream",
					body: `retry: 300\ndata: {"seq":${seq++}}\n\n`,
				}),
			);
			for (const viewport of VIEWPORTS) {
				hasStarted = false;
				await page.setViewportSize(viewport);
				await page.goto("about:blank");
				await page.goto(`${url}#exp:${numberOf("reading")}/v1/p2`);
				await expect(page.getByTestId("panel-case")).toBeVisible();
				hasStarted = true;
				await expect(page.getByTestId("now-line")).toHaveText(
					/^v3 has started: 1 of 6 replaysfor \d+:\d\dgo to v3$/,
				);
				await expect(page).toHaveURL(/\/p2$/);
				await expect(page.locator('[data-component="MoreCases"]')).toHaveCount(
					0,
				);
				await page.screenshot({
					path: join(
						process.env.GBENCH_PICTURES ?? test.info().outputPath(),
						`offered-${viewport.width}.png`,
					),
				});
			}
		},
		beforeV3,
		partAnswerOf,
	);
});
