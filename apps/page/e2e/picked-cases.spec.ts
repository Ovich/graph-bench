// A version tried on picked cases alone: its results' graph from none judged to six, the numbers beside it (runs-cases-waves#D43).
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { pickedMomentOf } from "./experiment-moments";
import { openedOn, overOf } from "./moments-page";

test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const SIZES = [
	{ width: 1536, height: 730, colorScheme: "dark" },
	{ width: 1920, height: 950, colorScheme: "light" },
] as const;

const PICKED = [
	{ count: 0, result: "judging", head: "2 replayed · 0 judged" },
	{
		count: 1,
		result: "can't tell from original",
		head: "2 replayed · 1 judged",
	},
	{ count: 2, result: "can't tell from original", head: "2 judged" },
	{ count: 6, result: "better than original", head: "6 judged" },
];

for (const { count, result, head } of PICKED)
	test(`${count} picked cases judged: what the list says, the graph in every row of the results, the replays adding up`, async ({
		page,
	}) => {
		test.setTimeout(60_000);
		await openedOn(
			page,
			async (url) => {
				for (const { colorScheme, ...size } of SIZES) {
					await page.setViewportSize(size);
					await page.emulateMedia({ colorScheme });
					await page.goto("about:blank");
					await page.goto(`${url}#exp:2/${count ? "compare:21" : "v1"}`);
					const row = page.getByTestId("version-v1");
					const lines = page.locator(
						'[data-component="CriterionGrid"] [data-line]',
					);
					await expect(row).toContainText(result);
					await expect(lines).toHaveCount(2);
					await expect(
						row.locator(".version-chart :is(i, b)").first(),
					).toBeVisible({ visible: count > 0 });
					for (const line of await lines.all()) {
						const graph = line.locator('[data-component="IntervalPlot"]');
						await expect(graph).toBeVisible();
						// its bar and its point
						await expect(graph.locator("> i, > b")).toHaveCount(count ? 2 : 0);
					}
					if (count)
						for (const line of await lines.all()) {
							const numbers = await line.locator(".dg-num").allTextContents();
							const replays = numbers
								.slice(0, 3)
								.reduce((sum, each) => sum + Number(each), 0);
							expect(replays, "worse, same and better").toBe(count * 3);
						}
					if (count)
						await expect(
							page.locator('[data-component="CriterionGrid"] .dg-head'),
						).toContainText(`on ${count} of 16 cases`);
					await expect(
						page.locator('[data-component="NodeCases"]'),
					).toContainText(head);
					await expect(page.getByTestId("now-line")).toContainText(
						count < 2
							? `Judging v1: ${count * 3} of 6 replays`
							: `${count} of 16 cases`,
					);
					expect(await page.locator(".xp-panels").textContent()).not.toMatch(
						/too few|first look|needs \d/i,
					);
					if (process.env.GBENCH_PICTURES)
						await page.screenshot({
							path: join(
								process.env.GBENCH_PICTURES,
								`picked-${count}-${size.width}-${colorScheme}.png`,
							),
						});
					expect(await overOf(page)).toEqual([]);
				}
			},
			undefined,
			pickedMomentOf(count),
		);
	});
