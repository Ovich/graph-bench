import type {
	InstanceState,
	OverviewExperiment,
	ThreadsUnnamed,
} from "@graph-bench/contracts";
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
	const { recorded = 0 } = experiment ?? {};
	return {
		...state,
		project: { ...state.project, name: "shop-bot" },
		...(experiment ? { experiments: { count: 1 } } : {}),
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
						aDay: spending.dollars,
						extension: 0,
						startsAgainAt: new Date(Date.now() + 3_600_000).toISOString(),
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
	path === "/api/experiments-listed"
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
const statesOnTheWay = (): {
	at: string;
	is: FirstMoment;
	says: string;
}[] => {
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
		moment("goal", "Next: a run for each case"),
		{
			at: "threads come in",
			is: withExperiment(goal, { unnamed: threadsNow(9) }),
			says: "9 threads recorded since it opened, one running now, none named yet",
		},
		moment("runs", "Next: a run for each case"),
		{
			at: "a budget to come",
			is: withExperiment(firstMoment("runs"), {
				yourTurn: { kind: "budget", cases: 2, dollars: 0.004 },
			}),
			says: "Then a budget: less than $0.01 for these 2 cases so far.",
		},
		{
			at: "each has its run",
			is: withExperiment(firstMoment("budget"), { yourTurn: undefined }),
			says: "Next: the original's replays",
		},
		moment("budget", "Tell your agent how much it may spend a day."),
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
			await page.route("**/api/state", async (route) => {
				const answer = await route.fetch();
				await route.fulfill({ json: stateAt(await answer.json(), shown) });
			});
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

/** So many threads just recorded, the last one with a run going. */
const threadsNow = (count: number): ThreadsUnnamed => ({
	count,
	running: 1,
	latest: Array.from({ length: count }, (_, at) => ({
		thread: `t${at}`,
		said: `Where is my order ${at}?`,
		runs: 1,
		...(at === count - 1
			? { is: "running" as const }
			: { endedAt: new Date().toISOString() }),
	})),
});

test("left open on an experiment that ends with nothing tried as the next opens, the page goes over to it; Back returns, and its line has the way", async ({
	page,
}) => {
	const [first] = firstMoment("goal").overview.experiments;
	if (!first) throw new Error("the moment has an experiment");
	let hasNext = false;
	let seq = 1;
	const second = { ...first, n: 2, step: "support/write" };
	const { detail } = firstMoment("goal");
	await openedOn(
		page,
		async (url) => {
			await page.route("**/api/live", (route) =>
				route.fulfill({
					contentType: "text/event-stream",
					body: `retry: 200\ndata: {"seq":${seq}}\n\n`,
				}),
			);
			await page.setViewportSize({ width: 1536, height: 730 });
			const line = page.getByTestId("now-line");
			const top = async () =>
				(await page.locator(".xp-panels").boundingBox())?.y;
			await page.goto(`${url}#exp:1/original`);
			await expect(line).toContainText("3 cases in the list");
			const before = await top();
			hasNext = true;
			seq = 2;
			await expect(page).toHaveURL(/#exp:2/);
			await page.goBack();
			await expect(page).toHaveURL(/#exp:1\/original$/);
			await expect(line).toHaveText(
				"EndedNo version was tried.exp:2 has opened go to exp:2",
			);
			await page.waitForTimeout(1_000);
			await expect(page, "back on it, it stays").toHaveURL(/#exp:1\/original$/);
			expect(await top()).toBe(before);
			await page.screenshot({ path: pictureOf("next-opened-1536") });
			await line.getByRole("button", { name: "go to exp:2" }).click();
			await expect(page).toHaveURL(/#exp:2/);
		},
		undefined,
		(path) =>
			path === "/api/experiments-listed"
				? {
						experiments: hasNext
							? [second, { ...first, phase: "ended", ended: "stopped" }]
							: [first],
					}
				: path.endsWith("/versions/original")
					? detail
					: undefined,
	);
});

test("a case's run that comes while the screen is open stands at the case's own place, the others keep theirs", async ({
	page,
}) => {
	let moment = firstMoment("runs");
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
			const places = ["late-order", "charged-twice", "new-address"].map(
				(name) => words.indexOf(name),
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
				"Next: a run for each case",
			);
			expect(await placesOf()).toEqual(before);
			expect(page.url()).toContain("#exp:1");
			// its first step begun, of an app no server of is up: the strip as high as with none
			moment = firstMoment("runs");
			seq = 3;
			await expect(steps).toContainText("2 of 3 have a run");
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

test("the daily budget: none given warns; a day's, its extension and all of it spent; its detail opens and closes by the keyboard, a month of days, each opening on what it went on", async ({
	page,
}) => {
	test.setTimeout(90_000);
	const moment = firstMoment("installed");
	const dayOf = (spent: number, aDay: number, extension: number) => ({
		aDay,
		extension,
		spent: { total: spent, experiments: spent, labs: 0, recordings: 0 },
		left: Math.max(0, aDay + extension - spent),
	});
	const days = [
		{ name: "none", says: "No budget", tells: "Your agent proposes one." },
		{
			name: "normal",
			spending: dayOf(6.2, 15, 0),
			says: "$6.20 of $15",
			tells: "$8.80 left",
		},
		{
			name: "extended",
			spending: dayOf(18.4, 15, 10),
			says: "$18.40 of $25",
			tells: "today's extension $10",
		},
		{
			name: "out",
			spending: dayOf(25, 15, 10),
			says: "$25.00 of $25",
			tells: "Nothing left today",
		},
	];
	let day = days[0];
	const midnight = (back: number) =>
		new Date(new Date().setHours(0, 0, 0, 0) - back * 86_400_000).toISOString();
	const work = (kind: string, name: string, what: string, dollars: number) => ({
		kind,
		name,
		what,
		dollars,
		log: [1, 2].map((nth) => ({
			at: new Date(Date.now() - nth * 1_500_000).toISOString(),
			what: `v${nth} · 18 replays`,
			dollars: dollars / 2,
		})),
	});
	const monthOf = (month: string, spent: number, count: number) => ({
		month,
		months: ["2026-11", "2026-12"],
		dollars: spent + 7 * (count - 1),
		days: Array.from({ length: count }, (_, back) => ({
			day: midnight(back),
			dollars: back ? 7 : spent,
			works: [
				work(
					"experiment",
					"Replies say when orders arrive, and why they are late",
					"exp:18 · original, v1, v2 · 108 replays",
					(back ? 7 : spent) * 0.9,
				),
				work("lab", "late-order-tone", "lab:late-order-tone · 3 sends", 0.1),
			],
		})),
	});
	await openedOn(
		page,
		async (url) => {
			await page.route("**/api/state", async (route) => {
				const answer = await route.fetch();
				const { spending: _none, ...state } = stateAt(
					await answer.json(),
					moment,
				);
				await route.fulfill({
					json: {
						...state,
						...(day?.spending
							? {
									spending: {
										...day.spending,
										startsAgainAt: new Date(
											Date.now() + 3 * 3_600_000 + 90_000,
										).toISOString(),
									},
								}
							: {}),
					},
				});
			});
			await page.route("**/api/spending**", (route) =>
				route.fulfill({
					json: route.request().url().endsWith("2026-11")
						? monthOf("2026-11", 3, 2)
						: monthOf("2026-12", day?.spending?.spent.total ?? 0, 24),
				}),
			);
			for (const colorScheme of ["light", "dark"] as const)
				for (const width of [1440, 820, 390]) {
					await page.emulateMedia({ colorScheme });
					await page.setViewportSize({ width, height: 700 });
					const lengths = new Set<number>();
					for (day of days) {
						await page.goto("about:blank");
						await page.goto(`${url}#experiments`);
						const budget = page.locator('[data-component="DailyBudget"]');
						const button = budget.getByRole("button");
						await expect(button).toHaveText(day.says);
						await button.focus();
						await page.keyboard.press("Enter");
						const detail = budget.getByRole("region");
						await expect(detail).toContainText(day.tells);
						if (day.spending) {
							await expect(detail).toContainText(
								"Starts again at midnight, in 3 h 1 min",
							);
							const bar = await button.locator(".daybar").boundingBox();
							lengths.add(Math.round(bar?.width ?? 0));
							const lines = detail.locator('[data-component="SpendDay"]');
							await expect(lines).toHaveCount(24);
							await lines.nth(1).locator("summary").first().click();
							await lines.first().locator("summary").first().click();
							// one day open at a time
							await expect(detail.locator(".day[open]")).toHaveCount(1);
							await expect(detail.locator(".day[open] .sorts")).toContainText(
								"Labs $0.10",
							);
							await lines.first().locator(".work summary").first().click();
							await expect(
								lines.first().getByRole("listitem").first(),
							).toBeVisible();
						}
						await expect(detail.locator("input, a")).toHaveCount(0);
						const box = await detail.boundingBox();
						const main = await page.getByRole("main").boundingBox();
						expect(box?.x).toBeGreaterThanOrEqual(main?.x ?? 0);
						expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
							width,
						);
						expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(700);
						await page.screenshot({
							path: pictureOf(`budget-${day.name}-${width}-${colorScheme}`),
							clip: { x: 0, y: 0, width, height: 620 },
						});
						if (day.spending) {
							await detail.getByLabel("the month before").click();
							await expect(detail).toContainText("November 2026");
							await expect(
								detail.locator('[data-component="SpendDay"]'),
							).toHaveCount(2);
							await expect(
								detail.getByLabel("the month before"),
							).toBeDisabled();
						}
						await page.keyboard.press("Escape");
						await expect(detail).toHaveCount(0);
					}
					// one width, whatever the day holds
					expect([...lengths]).toEqual([110]);
				}
		},
		undefined,
		answerAt(() => moment),
	);
});

test("a rehearsal: its chip in the band before the words, amber as its pulse, at work and at rest; gone once the original runs on the rest", async ({
	page,
}) => {
	test.setTimeout(90_000);
	const moment = firstMoment("replay");
	const since = new Date().toISOString();
	const stepsOn = [
		{
			name: "replaying",
			stands: 1,
			now: "replaying",
			says: "Replaying the original on 1 of 3 cases",
		},
		{
			name: "judging",
			stands: 1,
			now: "judging",
			says: "Judging the original against itself",
		},
		{ name: "at-rest", stands: 1, now: undefined, says: "" },
		{
			name: "the-rest",
			stands: 3,
			now: "replaying",
			says: "Replaying the original",
		},
	];
	let step = stepsOn[0];
	const asStepped = (): FirstMoment => {
		const { overview, ...rest } = moment;
		const [first, ...others] = overview.experiments;
		if (!first) return moment;
		const { now: _now, versions, ...its } = first;
		return {
			...rest,
			overview: {
				...overview,
				experiments: [
					{
						...its,
						versions: versions.map((each) => ({
							...each,
							stands: [0, 1, 2].map((nth) =>
								nth < (step?.stands ?? 0) ? "in this wave" : "not tried",
							),
						})),
						...(step?.now
							? {
									now: {
										what: step.now as "replaying",
										on: "original",
										since,
										done: 2,
										of: 6,
									},
								}
							: {}),
					},
					...others,
				],
			},
		};
	};
	await openedOn(
		page,
		async (url) => {
			await page.route("**/api/state", async (route) => {
				const answer = await route.fetch();
				await route.fulfill({
					json: stateAt(await answer.json(), asStepped()),
				});
			});
			for (const colorScheme of ["light", "dark"] as const)
				for (const width of [1440, 390]) {
					await page.emulateMedia({ colorScheme });
					await page.setViewportSize({ width, height: 700 });
					for (step of stepsOn) {
						await page.goto("about:blank");
						await page.goto(`${url}#exp:1/original`);
						const band = page.getByTestId("now-line");
						await expect(band).toContainText(step.says);
						const chip = band.getByText("Rehearsal", { exact: true });
						await expect(chip).toHaveCount(step.stands === 3 ? 0 : 1);
						const pulse = band.locator(".pulse.live");
						await expect(pulse).toHaveCount(step.now ? 1 : 0);
						const dot = page.locator('[data-component="OriginalSays"] .pulse');
						await expect(dot).toHaveCount(1);
						await expect(dot).toHaveClass(
							step.stands === 3
								? "pulse live"
								: step.now
									? "pulse live amber"
									: "pulse amber",
						);
						if (step.stands !== 3) {
							const amber = await chip.evaluate(
								(it) => getComputedStyle(it).color,
							);
							if (step.now)
								expect(
									await pulse.evaluate(
										(it) => getComputedStyle(it).backgroundColor,
									),
								).toBe(amber);
							const [its, words] = [
								await chip.boundingBox(),
								await band.locator("b").first().boundingBox(),
							];
							expect((its?.x ?? 0) + (its?.width ?? 0)).toBeLessThan(
								words?.x ?? 0,
							);
						}
						await page.screenshot({
							path: pictureOf(`rehearsal-${step.name}-${width}-${colorScheme}`),
							clip: { x: 0, y: 0, width, height: 330 },
						});
					}
				}
		},
		undefined,
		answerAt(asStepped),
	);
});
