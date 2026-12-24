import type { InstanceState } from "@graph-bench/contracts";
import { expect, test } from "@playwright/test";
import {
	type FirstMoment,
	firstMoment,
	MOMENTS,
} from "../src/experiment/first-moments.fixture";
import { openedOn, overOf, pictureOf, VIEWPORTS } from "./moments-page";

// The eight moments of an experiment before its first version (runs-cases-waves#D36), at the two sizes that decide, light
// and dark: one screen, the original open on it, nothing cut, nothing sideways; what each says its unit test holds.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

/** The project's state with what this moment has of an app, of runs, of an experiment and a budget. */
const stateAt = (
	state: InstanceState,
	{ hasApp, spending, overview }: FirstMoment,
): InstanceState => {
	const [experiment] = overview.experiments;
	const { recorded = 0, playing } = experiment ?? {};
	return {
		...state,
		project: { ...state.project, name: "shop-bot" },
		...(experiment ? { experiments: { count: 1 } } : {}),
		...(playing ? { recording: { on: true, since: playing.since } } : {}),
		servers: hasApp
			? [
					{
						url: "http://127.0.0.1:9",
						language: "python",
						up: true,
						capture: "active",
						graphs: [
							{
								graph_id: "support",
								assistant_id: "a",
								name: "support",
								runCount: recorded,
							},
						],
					},
				]
			: [],
		...(spending
			? {
					spending: {
						cap: { dollars: spending.dollars, ok: "", at: "", since: "" },
						spent: {
							total: spending.spent,
							experiments: spending.spent,
							labs: 0,
							recordings: 0,
						},
						left: spending.dollars - spending.spent,
					},
				}
			: {}),
	};
};

/** What an experiments path answers at the moment it is asked. */
const answerAt = (momentNow: () => FirstMoment) => (path: string) =>
	path === "/api/experiments"
		? momentNow().overview
		: path === "/api/experiments/1/versions/original"
			? momentNow().detail
			: undefined;

test("each moment before a version, from the project with no experiment on: the original open beside its strip, nothing cut, nothing sideways", async ({
	page,
}) => {
	test.setTimeout(150_000);
	let moment = firstMoment("installed");
	await openedOn(
		page,
		async (url) => {
			await page.route("**/api/state", async (route) => {
				const answer = await route.fetch();
				await route.fulfill({ json: stateAt(await answer.json(), moment) });
			});
			for (const colorScheme of ["light", "dark"] as const)
				for (const viewport of VIEWPORTS) {
					await page.emulateMedia({ colorScheme });
					await page.setViewportSize(viewport);
					for (const name of MOMENTS) {
						moment = firstMoment(name);
						const at = `${name} ${viewport.width} ${colorScheme}`;
						await page.goto("about:blank");
						await page.goto(
							`${url}#${name === "installed" ? "experiments" : "exp:1"}`,
						);
						const steps = page.locator('[data-component="StageSteps"]');
						await expect(steps, at).toBeVisible();
						await expect(steps.locator("> div"), at).toHaveCount(5);
						await expect(page.getByTestId("now-line"), at).toBeVisible();
						await expect.poll(() => overOf(page), { message: at }).toEqual([]);
						await page.screenshot({
							path: pictureOf(
								`${name}-${viewport.width}x${viewport.height}-${colorScheme}`,
							),
						});
					}
				}
		},
		undefined,
		answerAt(() => moment),
	);
});

test("the screen left open since install becomes the first experiment's as it starts, its places where they were", async ({
	page,
}) => {
	let moment = firstMoment("installed");
	let seq = 1;
	await openedOn(
		page,
		async (url) => {
			await page.route("**/api/live", (route) =>
				route.fulfill({
					contentType: "text/event-stream",
					body: `retry: 200\ndata: {"seq":${seq}}\n\n`,
				}),
			);
			await page.goto(`${url}#experiments`);
			const steps = page.locator('[data-component="StageSteps"]');
			const list = page.locator('[data-component="VersionList"]');
			await expect(steps).toBeVisible();
			await expect(page.getByTestId("overview-empty")).toBeVisible();
			const placesOf = async () => {
				const strip = await steps.boundingBox();
				return [(await list.boundingBox())?.y, strip?.y, strip?.height];
			};
			const before = await placesOf();
			moment = firstMoment("goal");
			seq = 2;
			await expect(page.getByTestId("now-line")).toContainText(
				"Experiment opened",
			);
			expect(await placesOf()).toEqual(before);
			expect(page.url()).toContain("#exp:1");
			// its first step begun, of an app no server of is up: the strip as high as with none
			moment = firstMoment("play");
			seq = 3;
			await expect(steps.locator("> .now")).toBeVisible();
			expect(await placesOf()).toEqual(before);
			// the list is one press away, and stays
			await page.getByTestId("experiments-entry").click();
			await expect(page.getByTestId("experiment-line-1")).toBeVisible();
			seq = 4;
			await page.waitForTimeout(600);
			await expect(page.getByTestId("experiment-line-1")).toBeVisible();
		},
		undefined,
		answerAt(() => moment),
	);
});
