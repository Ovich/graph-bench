import type { InstanceState, OverviewExperiment } from "@graph-bench/contracts";
import { expect, test } from "@playwright/test";
import {
	type FirstMoment,
	firstMoment,
	MOMENTS,
	type Moment,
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

/** What is said at each state from install to the first version judged, those between two moments too: drafted, the rubric
 * written and nothing asked yet, a line stopped, v1 there and not judged. */
const statesOnTheWay = (): { at: string; is: FirstMoment; says: string }[] => {
	const goal = firstMoment("goal");
	const ask = firstMoment("ask");
	const ready = firstMoment("ready");
	const [judging] = firstMoment("judge").overview.experiments;
	const withExperiment = (
		moment: FirstMoment,
		more: Partial<OverviewExperiment>,
	): FirstMoment => ({
		...moment,
		overview: {
			experiments: moment.overview.experiments.map((each) => ({
				...each,
				...more,
			})),
		},
	});
	const [opened] = goal.overview.experiments;
	const [judged] = ready.overview.experiments;
	const stopped = {
		at: 1 as const,
		words: "",
		halt: {
			cause: "original stopped, 3 replays in a row failed: r4",
			who: "agent" as const,
		},
	};
	const moment = (at: Moment, says: string) => ({
		at,
		is: firstMoment(at),
		says,
	});
	return [
		moment("installed", "Tell your agent what should get better"),
		{
			at: "drafted",
			is: {
				...firstMoment("installed"),
				overview: {
					experiments: [],
					setups: [
						{
							file: "experiments/support.yaml",
							graph: "support",
							goal: opened?.question ?? "",
							at: opened?.at ?? "",
							done: 1,
							questions: { written: 0, of: 1 },
						},
					],
				},
			},
			says: "Experiment drafted",
		},
		moment("goal", "Experiment opened"),
		moment("play", "Recording your app"),
		moment("budget", "Tell your agent how much it may spend."),
		moment("replay", "Replaying the original"),
		{
			at: "stopped",
			is: withExperiment(firstMoment("replay"), {
				now: undefined,
				stage: stopped,
			}),
			says: "Stopped",
		},
		moment("ask", "Next: the rubric"),
		{
			at: "rubric written",
			is: withExperiment(ask, {
				questions: judging?.questions ?? [],
				// not judged on it, the bench names no next version
				nextToCome: undefined,
			}),
			says: "Next: judging the original",
		},
		moment("judge", "Judging"),
		moment("ready", "Done: the original is judged"),
		{
			at: "v1 there, not judged",
			is: withExperiment(ready, {
				nextToCome: undefined,
				versions: [
					...(judged?.versions ?? []),
					{
						name: "v1",
						original: false,
						commit: "b52d0f3bbbb",
						unjudged: true,
					},
				],
			}),
			says: "Next: judging v1",
		},
	];
};

test("the screen left open from install to v1: at every state the line, a word in the original's row, the panels' top where it was", async ({
	page,
}) => {
	test.setTimeout(120_000);
	const states = statesOnTheWay();
	let shown = states[0]?.is ?? firstMoment("installed");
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
			for (const viewport of VIEWPORTS) {
				await page.setViewportSize(viewport);
				shown = states[0]?.is ?? shown;
				await page.goto("about:blank");
				await page.goto(`${url}#experiments`);
				const line = page.getByTestId("now-line");
				const panels = page.locator(".xp-panels");
				let top: number | undefined;
				for (const { at, is, says } of states) {
					shown = is;
					seq++;
					const where = `${at} ${viewport.width}`;
					await expect(line, where).toContainText(says);
					await page.screenshot({
						path: pictureOf(
							`way-${at.replaceAll(/\W+/g, "-")}-${viewport.width}`,
						),
					});
					const box = await panels.boundingBox();
					top ??= box?.y;
					expect(box?.y, where).toBe(top);
					if (!at.startsWith("v1"))
						await expect(
							page.locator('[data-component="OriginalSays"] b'),
							where,
						).not.toBeEmpty();
				}
			}
		},
		undefined,
		answerAt(() => shown),
	);
});

test("a case recorded while the screen is open comes last, those there keep their places", async ({
	page,
}) => {
	let moment = firstMoment("play");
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
			await page.goto(`${url}#exp:1`);
			const cases = page.locator('[data-component="NodeCases"]');
			await expect(cases).toContainText("2 cases");
			moment = firstMoment("budget");
			seq = 2;
			await expect(cases).toContainText("3 cases");
			const words = await cases.innerText();
			const places = ["Where is my order?", "charged twice", "the address"].map(
				(opens) => words.indexOf(opens),
			);
			expect(places).toEqual([...places].sort((one, other) => one - other));
			expect(places[0]).toBeGreaterThan(0);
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
