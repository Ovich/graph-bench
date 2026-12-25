import type {
	ActivityRow,
	ComparisonDetail,
	ExperimentsOverview,
} from "@graph-bench/contracts";
import { expect, type Page, test } from "@playwright/test";
import { momentAnswerOf } from "./experiment-moments";
import { linesOf, openedOn, overOf, VIEWPORTS } from "./moments-page";

// An experiment at each of its moments (runs-cases-waves#D1, #D8, #D13), at the two sizes that decide, light and dark:
// nothing cut, nothing sideways; before a version its conversations and the original's answers, then a version's result and
// its first case in sight. The instance runs under a scratch HOME; its experiments answers are stood in for.
// scrollbars drawn, as a person sees them: Chromium headless hides them, and the room they take
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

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
		const pair = page.locator('[data-component="AtlasPair"]');
		const filled = page
			.getByTestId("panel-version")
			.locator("[data-case]")
			.first();
		const moments = [
			["list", "#experiments", page.getByTestId("experiment-line-1")],
			["nothing-recorded", "#exp:8", page.getByTestId("experiment-page")],
			["cases-to-run", "#exp:9", page.getByTestId("experiment-page")],
			["filled", "#exp:7", filled],
			["filled-pair", "#exp:7/original/p1", pair],
			["original-judging", "#exp:10", firstCase],
			["original-judged", "#exp:11", firstCase],
			["original-pair", "#exp:11/original/p1", pair],
			["left-over", "#exp:11/original/p3", pair],
			["under-six-list", "#exp:2", page.getByTestId("version-v1")],
			["under-six", "#exp:2/v1", firstCase],
			["from-six-list", "#exp:1", page.getByTestId("version-v3")],
			["from-six", "#exp:1/v3", firstCase],
			["replaying", "#exp:1/v4", firstCase],
			["confirmation", "#exp:1/compare:14", firstCase],
			["stopped", "#exp:2/v2", firstCase],
			["original", "#exp:1/original", firstCase],
			["pair", "#exp:1/compare:13/p6", pair],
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

test("before a version the original is open by itself, its cases as they are filled; a pair opened by the keyboard, Esc back to its row, then to the list", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await openedOn(page, async (url) => {
		await page.goto(`${url}#experiments`);
		await page.getByTestId("experiment-line-7").click();
		const row = page.getByTestId("version-original");
		await expect(row).toHaveAttribute("aria-current", "true");
		const panel = page.getByTestId("panel-version");
		await expect(panel).toContainText("your app when this started");
		await expect(panel.locator("[data-case]")).toHaveCount(3);
		// the one no replay was asked for stands in its place, in one line
		await expect(panel.locator('[data-component="UntriedCase"]')).toHaveCount(
			1,
		);
		await expect(panel.locator("[data-case]").last()).toContainText(
			"not replayed, not judged",
		);
		const first = panel.locator('[data-pair="p1"]');
		await first.focus();
		await page.keyboard.press("Enter");
		const sides = page.locator('[data-component="PairSide"]');
		await expect(sides).toContainText([
			"original · replay 1",
			"original · replay 2",
		]);
		await expect(sides.first()).toContainText("(original, p1)");
		await expect(page).toHaveURL(/#exp:7\/original\/p1$/);
		await page.keyboard.press("Escape");
		await expect(sides).toHaveCount(0);
		await expect(first).toBeFocused();
		await page.keyboard.press("Escape");
		await expect(panel).toHaveCount(0);
		await expect(row).toBeFocused();
		// its own address opens it too, whatever comes next
		await page.goto(`${url}#exp:11`);
		await expect(panel).toContainText("your app when this started");
		await expect(page.getByTestId("version-v1")).toContainText("comes next");
	});
});

test("the original judged : its cases in one list, two replays a row with the judges' answers, then the one left over; each row opens as a version's pair does, a case at its own address on its first", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await openedOn(page, async (url) => {
		await page.setViewportSize({ width: 1536, height: 730 });
		await page.goto(`${url}#exp:1/original`);
		const panel = page.getByTestId("panel-version");
		await expect(panel.locator('[data-pair="p1"]')).toBeVisible();
		await expect(panel.getByText(/^Wave \d/)).toHaveCount(0);
		await expect(panel.locator('[data-pair="p1"]')).toHaveText(
			/^1 · 2differs: replay 2(differs: )?✓, [✓✕]$/,
		);
		await expect(panel.locator('[data-pair="p3"]')).toHaveText(
			/^3not compared[✓✕]$/,
		);
		await expect(panel.locator(".xp-case-head .delta .term")).toHaveCount(0);
		await expect(
			panel.locator(".xp-count, .xp-zero"),
			"no count of better or worse against itself",
		).toHaveCount(0);
		// one open before it was judged with the first
		await page.goto(`${url}#exp:1/original/p2`);
		const sides = page.locator('[data-component="PairSide"]');
		await expect(sides).toContainText([
			"original · replay 1",
			"original · replay 2",
		]);
		await expect(sides.nth(1)).toContainText("(original, p2)");
		await expect(page.locator('[data-component="JudgesWords"]')).toBeVisible();
		// the one left over is a pair with one side: its own answers, none side by side
		await page.keyboard.press("ArrowDown");
		await expect(page).toHaveURL(/#exp:1\/original\/p3$/);
		await expect(sides).toContainText([
			"original · replay 3",
			"No second replay to judge it against.",
		]);
		await expect(page.locator('[data-component="JudgesWords"]')).toContainText(
			"not compared",
		);
		await page.goBack();
		await expect(sides.first()).toContainText("(original, p1)");
		await page.goto(`${url}#exp:1/original/nobody`);
		await expect(
			page.getByText("original was not replayed on nobody."),
		).toBeVisible();
		await page.goto(`${url}#exp:1/original/run-042`);
		await expect(sides.first()).toContainText("(original, p4)");
		await page.keyboard.press("Escape");
		await expect(page).toHaveURL(/#exp:1\/original$/);
	});
});

test("under six cases a press on a count shows the cases that have such a replay, a picked one too; the original's row opens on its cases", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await openedOn(page, async (url) => {
		await page.goto(`${url}#exp:2`);
		const row = page.getByTestId("version-v1");
		await expect(row).toContainText("can't tell");
		await expect(
			page.locator('[data-component="NoiseBand"]'),
			"no band before the original is read against itself",
		).toHaveCount(0);
		await row.click();
		const panel = page.getByTestId("panel-version");
		await expect(panel.locator(".xp-case")).toHaveCount(4);
		await expect(panel.getByText("picked", { exact: true })).toHaveCount(1);
		await expect(panel.locator(".few-cases")).toContainText("Only 3 cases.");
		await expect(panel.locator(".interval-end").first()).toHaveText(/^\S+$/);
		await panel.getByRole("button", { name: "tone: 1 worse" }).click();
		await expect(panel.locator(".xp-case")).toHaveCount(1);
		await expect(panel.locator(".xp-case")).toContainText("run-043");
		await page.getByTestId("version-original").click();
		await expect(panel.locator(".xp-case")).toHaveCount(3);
		await expect(panel).toContainText("your app when this started");
	});
});

/** The questions under names as long as a real experiment's. */
const LONG_NAMES: Record<string, string> = {
	tone: "says-when-they-start",
	length: "says-what-is-missing",
};
const longNamed = (answer: string) =>
	answer.replace(
		/"(reading|name)":"(tone|length)"/g,
		(_, key, name) => `"${key}":"${LONG_NAMES[name]}"`,
	);

test("at 1536 and 1920, a pair open or not: every column of the results, the interval's words beside its graph, both on their row's line", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await openedOn(
		page,
		async (url) => {
			for (const viewport of VIEWPORTS)
				for (const place of ["#exp:1/v3", "#exp:1/compare:13/p6"]) {
					await page.setViewportSize(viewport);
					await page.goto(`${url}${place}`);
					const at = `${place} ${viewport.width}`;
					const results = page.locator('[data-component="CriterionGrid"]');
					// who answers stands in a column where the results have the room, else in the name's tooltip; how many cases
					// they rest on goes beside "Criterion" before any head takes a second line
					const isNarrow = place.endsWith("/p6") && viewport.width === 1536;
					const heads = results.locator(".dg-head > span");
					await expect(heads, at).toHaveText([
						/^Criterion (\d+ replays|on 6 of 9 cases)$/,
						...(isNarrow ? [] : ["By"]),
						"Result",
						"Worse",
						"Same",
						"Better",
						"Score",
						/^Confidence interval( on 6 of 9 cases)?$/,
					]);
					expect(
						(await heads.allTextContents()).join().match(/on 6 of 9 cases/g),
					).toHaveLength(1);
					for (const head of await heads.all())
						expect(await linesOf(head), at).toBe(1);
					await expect.poll(() => overOf(page), { message: at }).toEqual([]);
					const intervals = results.locator(".interval-cell");
					await expect(intervals).toHaveCount(2);
					for (const interval of await intervals.all()) {
						const places = await interval.evaluate((cell) => {
							const boxOf = (box: Element | null) => {
								const { left, right, top, bottom, width } = (
									box as Element
								).getBoundingClientRect();
								return { left, right, width, middle: (top + bottom) / 2 };
							};
							return {
								low: boxOf(cell.querySelector(".interval-end.low")),
								high: boxOf(cell.querySelector(".interval-end.high")),
								graph: boxOf(cell.querySelector(".interval-graph")),
								row: boxOf(cell.closest(".dg-row")),
							};
						});
						expect(places.low.width, at).toBeGreaterThan(0);
						expect(places.low.right, at).toBeLessThanOrEqual(places.high.left);
						expect(places.graph.width, at).toBeGreaterThan(60);
						for (const { middle } of [places.low, places.high])
							expect(middle, at).toBeLessThan(places.graph.middle);
						expect(
							Math.abs(places.graph.middle - places.row.middle),
							at,
						).toBeLessThan(3);
					}
				}
		},
		longNamed,
	);
});

/** The words of the list, the stage's boxes and the results broken over two lines or past the box that holds them. */
const cutWordsOf = (page: Page) =>
	page.evaluate(() => {
		const cut: string[] = [];
		for (const place of document.querySelectorAll(
			'[data-pane]:not([hidden]) :is([data-component="ExperimentHead"], .xp-facts, [data-component="VersionList"], [data-component="CriterionGrid"], .stage-steps)',
		)) {
			const pane = place.closest("[data-pane]")?.getBoundingClientRect();
			const walk = document.createTreeWalker(place, NodeFilter.SHOW_TEXT);
			for (let text = walk.nextNode(); text; text = walk.nextNode()) {
				const within = text.parentElement;
				if (!within?.checkVisibility() || within.closest('[role="tooltip"]'))
					continue;
				const cell = within
					.closest(".dg-row > *, .stage-steps > div")
					?.getBoundingClientRect();
				for (const word of (text.textContent ?? "").matchAll(/\S+/g)) {
					const range = document.createRange();
					range.setStart(text, word.index);
					range.setEnd(text, word.index + word[0].length);
					const lines = [...range.getClientRects()];
					const right = Math.min(
						cell?.right ?? Number.POSITIVE_INFINITY,
						pane?.right ?? Number.POSITIVE_INFINITY,
					);
					if (
						new Set(lines.map(({ top }) => top)).size > 1 ||
						lines.some((line) => line.right > right + 1)
					)
						cut.push(word[0]);
				}
			}
		}
		return cut;
	});

test("at 1024 no word is cut or broken in the list, the stage's boxes and the results, a pair open or not", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await openedOn(
		page,
		async (url) => {
			await page.setViewportSize({ width: 1024, height: 768 });
			for (const place of [
				"#exp:1/v3",
				"#exp:1/compare:14",
				"#exp:1/compare:13/p6",
				"#exp:2/v1",
				"#exp:2/v2",
				"#exp:2/v1/p2",
			]) {
				await page.goto(`${url}${place}`);
				await expect(
					page.getByTestId("panel-version").locator("[data-pair]").first(),
				).toBeAttached();
				await expect
					.poll(() => cutWordsOf(page), { message: place })
					.toEqual([]);
				await page.screenshot({
					path: test
						.info()
						.outputPath(`at-1024-${place.replace(/\W+/g, "-")}.png`),
				});
			}
		},
		longNamed,
	);
});

test("a version opened by its address: ↓ and j go down its pairs, ↑ and k up, Enter opens the one reached; reloaded, Enter opens the first", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await openedOn(page, async (url) => {
		await page.setViewportSize({ width: 1536, height: 730 });
		await page.goto(`${url}#exp:1/compare:13`);
		const rows = page.getByTestId("panel-version").locator("[data-pair]");
		await expect(rows.first()).toBeVisible();
		await page.keyboard.press("j");
		await expect(rows.nth(0)).toBeFocused();
		await page.keyboard.press("ArrowDown");
		await page.keyboard.press("j");
		await expect(rows.nth(2)).toBeFocused();
		await page.keyboard.press("k");
		await expect(rows.nth(1)).toBeFocused();
		await page.keyboard.press("ArrowUp");
		await expect(rows.nth(0)).toBeFocused();
		await page.keyboard.press("ArrowDown");
		const reached = await rows.nth(1).getAttribute("data-pair");
		await page.keyboard.press("Enter");
		await expect(page).toHaveURL(new RegExp(`compare:13/${reached}$`));
		await page.keyboard.press("Escape");
		await expect(page.getByTestId("panel-case")).toHaveCount(0);
		await expect(page).toHaveURL(/compare:13$/);
		await page.reload();
		await expect(rows.first()).toBeVisible();
		const first = await rows.first().getAttribute("data-pair");
		await page.keyboard.press("Enter");
		await expect(page).toHaveURL(new RegExp(`compare:13/${first}$`));
	});
});

test("a version's confirmation comes: the pairs to label stay on their line, nothing under them goes down", async ({
	page,
}) => {
	test.setTimeout(90_000);
	const placesAt = async (isConfirming: boolean) => {
		const places: Record<string, number>[] = [];
		await openedOn(
			page,
			async (url) => {
				for (const viewport of VIEWPORTS) {
					await page.setViewportSize(viewport);
					await page.goto("about:blank");
					await page.goto(`${url}#exp:1/compare:13`);
					await expect(page.getByTestId("comparisons-run")).toHaveText(
						isConfirming ? "2 comparisons ▾" : "1 comparison ▾",
					);
					places.push(
						await page.getByTestId("panel-version").evaluate((panel) => {
							const topOf = (at: string) =>
								panel.querySelector(at)?.getBoundingClientRect().top ?? 0;
							return {
								label: topOf(".xp-sides > div > button:last-of-type"),
								stage: topOf(".stage-steps"),
							};
						}),
					);
				}
			},
			(answer) => {
				const held = JSON.parse(answer);
				for (const each of held.experiments ?? []) {
					if (each.n !== 1) continue;
					each.toLabel = 29;
					if (!isConfirming)
						each.comparisons = each.comparisons.filter(
							({ n }: { n: number }) => n !== 14,
						);
				}
				return JSON.stringify(held);
			},
		);
		return places;
	};
	expect(await placesAt(true)).toEqual(await placesAt(false));
});

/** The longest first words a conversation can bring, and the longest a version's stop says. */
const longestSaid = (answer: string) =>
	answer
		.replaceAll(
			'"said":"Hello"',
			`"said":"${"I have eleven years on the floor and no diploma. ".repeat(5).trim()}"`,
		)
		.replaceAll(
			"stopped · failed 3 in a row, TypeError",
			"stopped · 3 replays in a row never came back",
		);

/** The middle of what stands at a place of the page, and where it begins, in pixels. */
const standingOf = (page: Page, at: string) =>
	page
		.locator(at)
		.first()
		.evaluate((box) => {
			const { top, bottom, right } = box.getBoundingClientRect();
			return { top, right, middle: (top + bottom) / 2 };
		});

test("the prototype's places at 1920: a title over its line, the line over what it heads; a line a conversation, its runs in one column whatever was said", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await openedOn(
		page,
		async (url) => {
			await page.setViewportSize({ width: 1920, height: 950 });
			const apart = async (over: string, under: string, isTop = false) => {
				const [above, below] = [
					await standingOf(page, over),
					await standingOf(page, under),
				];
				return Math.round((isTop ? below.top : below.middle) - above.middle);
			};
			const versions = "[data-pane=versions]";
			await page.goto(`${url}#exp:2/v1`);
			await expect(page.locator(".stage-steps")).toBeVisible();
			expect(await apart(".xp-facts", `${versions} .dg-head`, true)).toBe(19);
			const version = "[data-pane=version]";
			expect(await apart(`${version} h2`, ".xp-sides")).toBe(29);
			expect(await apart(".xp-sides", ".stage-steps", true)).toBe(19);
		},
		longestSaid,
	);
});

test("a version's boxes are level, one bar or several; a version stopped is no higher in the list than one judged, at 1920; the noise band's hover in the page's type", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await openedOn(
		page,
		async (url) => {
			for (const viewport of VIEWPORTS) {
				await page.setViewportSize(viewport);
				for (const place of ["#exp:1/original", "#exp:1/v3"]) {
					await page.goto(`${url}${place}`);
					const boxes = page.locator(".stage-steps > div");
					await expect(boxes.first()).toBeVisible();
					const levels = await boxes.evaluateAll((all) =>
						all.map((box) => {
							const top = (part: Element | null | undefined) =>
								Math.round(part?.getBoundingClientRect().top ?? 0);
							const segment = box.querySelector(".wave-segments button");
							const inset = segment
								? Number.parseFloat(getComputedStyle(segment, "::before").top)
								: 0;
							const bar = segment ?? box.querySelector("i");
							return {
								name: top(box.querySelector("b")),
								count: top(box.querySelector(".count")),
								isToCome: box.classList.contains("next"),
								...(bar ? { bar: top(bar) + inset } : {}),
							};
						}),
					);
					// one to come has no bar yet (runs-cases-waves#D36)
					for (const { isToCome, bar } of levels)
						expect(bar === undefined, place).toBe(isToCome);
					for (const part of ["name", "count", "bar"] as const)
						expect(
							new Set(levels.flatMap((each) => each[part] ?? [])).size,
							`${part} ${place} ${viewport.width}: ${levels.map((each) => each[part]).join(" | ")}`,
						).toBe(1);
				}
			}
			await page.setViewportSize({ width: 1920, height: 950 });
			await page.goto(`${url}#exp:2/v1`);
			const stopped = page
				.getByTestId("version-v2")
				.getByText("never came back", { exact: false });
			await expect(stopped).toBeVisible();
			const heightOf = async (version: string) =>
				(await page.getByTestId(`version-${version}`).boundingBox())?.height ??
				0;
			expect(await heightOf("v2")).toBeLessThanOrEqual(await heightOf("v1"));
			await expect.poll(() => overOf(page)).toEqual([]);
			expect(
				await stopped.evaluate((words) => {
					const range = document.createRange();
					range.selectNodeContents(words);
					const row = words.closest(".dg-row")?.getBoundingClientRect();
					return (row?.right ?? 0) - range.getBoundingClientRect().right;
				}),
				"clear of its row's end",
			).toBeGreaterThan(5);
			await page.goto(`${url}#exp:2/original`);
			// two replays of the same code have no difference to go by (runs-cases-waves#D36)
			await expect(page.locator(".xp-band-grid > .delta")).toHaveText("");
			await page.goto(`${url}#exp:1/v3`);
			await page.locator(".interval-cell").first().hover();
			const band = page.locator('[data-component="IntervalTip"] strong').last();
			await expect(band).toHaveText(/^−\d+ to \+\d+$/);
			expect(
				await band.evaluate((words) => getComputedStyle(words).fontFamily),
				"its minus drawn as one, not as a hyphen",
			).toBe(
				await page
					.locator(".interval-end")
					.first()
					.evaluate((words) => getComputedStyle(words).fontFamily),
			);
		},
		longestSaid,
	);
});

test("the letters drawn wider, as Linux sets the page's own font to whole pixels: the interval's name and what stopped a version on one line at 1920, no word cut at 1024", async ({
	page,
}) => {
	test.setTimeout(90_000);
	// a quarter of a pixel a letter: the words below come out as wide here as there, where they are so by themselves
	if (process.platform !== "linux")
		await page.addInitScript(() => {
			const wider = new CSSStyleSheet();
			wider.replaceSync("* { letter-spacing: 0.25px; }");
			document.adoptedStyleSheets = [wider];
		});
	await openedOn(
		page,
		async (url) => {
			await page.setViewportSize({ width: 1920, height: 950 });
			await page.goto(`${url}#exp:1/v3`);
			const head = page.locator(
				'[data-component="VersionList"] .dg-head .term',
			);
			await expect(head).toBeVisible();
			await expect
				.poll(() => head.evaluate((name) => name.clientHeight))
				.toBeLessThan(24);
			await page.goto(`${url}#exp:2/v1`);
			const stopped = page
				.getByTestId("version-v2")
				.getByText("never came back", { exact: false });
			await expect(stopped).toBeVisible();
			await expect
				.poll(() =>
					stopped.evaluate((words) => {
						const range = document.createRange();
						range.selectNodeContents(words);
						return new Set([...range.getClientRects()].map(({ top }) => top))
							.size;
					}),
				)
				.toBe(1);
			await expect.poll(() => overOf(page)).toEqual([]);
			await page.setViewportSize({ width: 1024, height: 768 });
			for (const place of ["#exp:1/v3", "#exp:1/compare:13/p6"]) {
				await page.goto(`${url}${place}`);
				await expect(
					page.getByTestId("panel-version").locator("[data-pair]").first(),
				).toBeAttached();
				await expect
					.poll(() => cutWordsOf(page), { message: place })
					.toEqual([]);
			}
		},
		longestSaid,
	);
});

test("the Activity open: the agent's acts in bold with the bar, a reading plain; a long line has the free room, whole on hover past it (V1-55, V1-56)", async ({
	page,
}) => {
	test.setTimeout(90_000);
	const refusal =
		"over the project's budget: 17 replays (est. $0.0011) with $0.023 spent passes the $0.020 budget, which only the person raises";
	const failed = String.raw`v2 not ready: ModuleNotFoundError: No module named 'src.interview.not_there'; its log: C:\Users\someone\AppData\Local\Temp\bench\home\projects\c27c0cae20872858\versions\crewdesk-c27c0cae\server-logs\48a8496.log`;
	const said = (
		seq: number,
		text: string,
		more: Partial<ActivityRow> = {},
	): ActivityRow => ({
		seq,
		at: `2026-12-24T08:27:${String(seq).padStart(2, "0")}.000Z`,
		kind: "verb",
		act: false,
		text,
		...more,
	});
	// more than the list shows at once: it opens at its end, as after an afternoon's work
	const earlier = Array.from({ length: 40 }, (_, at) =>
		said(at + 1, `interview/r${at + 1} ran in the app`, { kind: "event" }),
	);
	const newest = [
		said(41, refusal),
		said(42, "exp:7 · v6 · the day first · on 7 cases, 3 replays", {
			act: true,
		}),
		said(43, failed, { act: true }),
		said(44, "v2 · 0 replays kept"),
	];
	const rows = [...earlier, ...newest];
	await openedOn(page, async (url) => {
		await page.route("**/api/activity*", (route) =>
			route.fulfill({
				json:
					new URL(route.request().url()).searchParams.get("since") === "0"
						? rows
						: [],
			}),
		);
		for (const colorScheme of ["light", "dark"] as const)
			for (const viewport of VIEWPORTS) {
				await page.emulateMedia({ colorScheme });
				await page.setViewportSize(viewport);
				await page.goto(`${url}#exp:1/v3`);
				await page.reload();
				await page.getByTestId("activity-toggle").click();
				const lines = page.getByTestId("activity-rows").locator(".line");
				const isNarrow = viewport.width === 1536;
				await expect(lines).toHaveCount(rows.length);
				expect(
					await lines.evaluateAll((all) =>
						all
							.slice(-4)
							.map((each) => [
								getComputedStyle(each).fontWeight,
								getComputedStyle(each.parentElement as Element).boxShadow !==
									"none",
								each.scrollWidth > each.clientWidth + 1,
							]),
					),
				).toEqual([
					["400", false, false],
					["600", true, false],
					["600", true, isNarrow],
					["400", false, false],
				]);
				const whole = page.locator('[data-component="cell-overflow"]');
				await lines.nth(rows.length - 2).hover();
				if (isNarrow) await expect(whole).toHaveText(failed);
				else await expect(whole).toBeHidden();
				await page.mouse.move(0, 0);
			}
	});
});

test("SH-11: a stop after judged waves: in the red box the stopped wave's segment is red, those done before it green", async ({
	page,
}) => {
	test.setTimeout(90_000);
	const inWaves = (answer: string) =>
		answer.replace(
			'"name":"v2 replays","done":4,"of":12,',
			'"name":"v2 replays","done":4,"of":12,"waves":[{"done":3,"of":3},{"done":1,"of":9}],',
		);
	await openedOn(
		page,
		async (url) => {
			for (const colorScheme of ["light", "dark"] as const)
				for (const viewport of VIEWPORTS) {
					await page.emulateMedia({ colorScheme });
					await page.setViewportSize(viewport);
					await page.goto(`${url}#exp:2/v2`);
					await page.reload();
					const segments = page.locator(
						'.stage-steps .halt [data-component="WaveSegments"] button',
					);
					await expect(segments).toHaveCount(2);
					const drawn = await segments.evaluateAll((all) => {
						const colourOf = (token: string) => {
							const swatch = document.createElement("i");
							swatch.style.color = `var(${token})`;
							document.body.append(swatch);
							const { color } = getComputedStyle(swatch);
							swatch.remove();
							return color;
						};
						const [judged, stopped] = all.map((each) =>
							getComputedStyle(each, "::before"),
						);
						return {
							judged: judged?.backgroundColor === colourOf("--ok"),
							stopped: stopped?.backgroundImage.includes(colourOf("--err")),
							grounds: all.map(
								(each) => getComputedStyle(each).backgroundColor,
							),
						};
					});
					const none = "rgba(0, 0, 0, 0)";
					expect(drawn).toEqual({
						judged: true,
						stopped: true,
						grounds: [none, none],
					});
				}
		},
		inWaves,
	);
});

/** The answer with the question that must not get worse asked at the final step, and so read first in all it holds. */
function guardAtFinalStep(answer: string): string {
	const read = JSON.parse(answer) as Partial<ComparisonDetail>;
	if (!read.pairs || !read.comparison) return answer;
	for (const { readings } of read.pairs) readings.reverse();
	for (const { deltas } of read.cases ?? []) deltas.reverse();
	read.comparison.verdicts.reverse();
	for (const verdict of read.comparison.verdicts)
		if (verdict.guardrail) verdict.nodes = ["send"];
	return JSON.stringify({
		...read,
		experiment: { ...read.experiment, final: "agent/send" },
	});
}

test("F2: beside a guard at the final step, a version's cases open on the question that decides: its column first, its order, its Δ", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await openedOn(
		page,
		async (url) => {
			await page.goto(`${url}#exp:1/v3`);
			const panel = page.getByTestId("panel-version");
			await expect(panel.locator("[data-pair]").first()).toBeVisible();
			await expect(
				panel.getByLabel("order the cases by").locator("option:checked"),
			).toHaveText("list");
			const columns = panel.locator(
				'[data-component="CasesBand"] [data-criterion]',
			);
			expect(
				await columns.evaluateAll((all) =>
					all.map((each) => (each as HTMLElement).dataset.criterion),
				),
			).toEqual(["tone", "length"]);
			const deltas = await panel.locator(".xp-case .delta").allTextContents();
			expect(deltas).toContain("Δ +1.00");
			// the guard's, on every case
			expect(deltas).not.toContain("Δ −0.33");
		},
		guardAtFinalStep,
	);
});

test("F18: a replay's long texts and the JSON in them stay inside its card, side by side", async ({
	page,
}) => {
	test.setTimeout(90_000);
	const unbroken = JSON.stringify({ person: { tasks: ["x".repeat(900)] } });
	const words = "Worked six years on the night shift. ".repeat(12);
	const outputs = [
		{ summary: words, sent: "y".repeat(900) },
		{
			handed: {
				conversation: [{ content: `--- application\n${unbroken}` }, { words }],
			},
		},
	];
	for (const [at, output] of outputs.entries())
		await openedOn(
			page,
			async (url) => {
				for (const width of [1920, 1536, 820]) {
					await page.setViewportSize({ width, height: 900 });
					await page.goto(`${url}#exp:1/original/p2`);
					const sides = page.locator('[data-component="PairSide"]');
					const heads = sides.locator("header b");
					// the original's replays two and two, as its judges have them (runs-cases-waves#D23)
					await expect(heads).toHaveText([
						"original · replay 1",
						"original · replay 2",
					]);
					if (at === 1)
						for (const button of await sides.getByText("expand all").all())
							await button.click();
					await page.screenshot({
						path: test.info().outputPath(`output-${at}-${width}.png`),
					});
					const over = await sides.evaluateAll((cards) =>
						cards.flatMap((card) => {
							const edge = card.getBoundingClientRect().right + 1;
							const rightOf = (each: Element) =>
								each.getBoundingClientRect().right;
							// what a box scrolls sideways is seen no further than its own edge
							const seenTo = (each: Element) => {
								let right = rightOf(each);
								for (
									let box = each.parentElement;
									box && box !== card;
									box = box.parentElement
								)
									if (/auto|scroll/.test(getComputedStyle(box).overflowX))
										right = Math.min(right, rightOf(box));
								return right;
							};
							return [...card.querySelectorAll("*")]
								.filter((each) => seenTo(each) > edge)
								.map((each) => `${each.tagName}.${each.className}`);
						}),
					);
					expect(over, `output ${at} at ${width}`).toEqual([]);
					// however deep, a value is read in words, the tree going sideways for it
					expect(
						await sides.locator(".jv-tree .jv-str").evaluateAll(
							(values) =>
								values.filter((each) => {
									const { width, height } = each.getBoundingClientRect();
									return width < 100 && height > 60;
								}).length,
						),
						`values squeezed, output ${at} at ${width}`,
					).toBe(0);
					// the third is never lost: one step on, by itself, with why nothing stands beside it
					await page.getByRole("button", { name: "next replay" }).click();
					await expect(page).toHaveURL(/\/original\/p3$/);
					await expect(heads.first()).toHaveText("original · replay 3");
					await expect(sides.nth(1)).toContainText(
						"No second replay to judge it against.",
					);
				}
			},
			(answer) => {
				const read = JSON.parse(answer);
				for (const side of [read.a, read.b])
					for (const node of side?.nodes ?? []) node.output = output;
				return JSON.stringify(read);
			},
		);
});

test("F40: another comparison takes the place of the one read, its first read failing, the next slow, an older answer coming last: no case leaves the list; the page goes on to it", async ({
	page,
}) => {
	test.setTimeout(90_000);
	const [BEFORE, AFTER] = [11, 90];
	for (const isTakenOn of [true, false])
		await openedOn(page, async (url) => {
			let isReplaced = false;
			let reads = 0;
			const later = (ms: number) =>
				new Promise((resolve) => setTimeout(resolve, ms));
			await page.route("**/api/live", async (route) => {
				await later(150);
				reads += 1;
				await route.fulfill({
					contentType: "text/event-stream",
					body: `retry: 50\ndata: {"seq":${reads}}\n\n`,
				});
			});
			await page.route("**/api/experiments", (route) => {
				const overview = structuredClone(
					momentAnswerOf("/api/experiments"),
				) as ExperimentsOverview;
				const experiment = overview.experiments.find(({ n }) => n === 1);
				const judged = experiment?.comparisons.find(({ n }) => n === BEFORE);
				if (isReplaced && experiment && judged) {
					// on the same questions it says it took the earlier one on; on others, the earlier stands beside it
					experiment.comparisons = [
						{
							...judged,
							n: AFTER,
							...(isTakenOn ? { tookOn: [BEFORE] } : {}),
						},
						...experiment.comparisons.filter(
							({ n }) => !isTakenOn || n !== BEFORE,
						),
					];
					for (const version of experiment.versions)
						if (version.result === BEFORE) version.result = AFTER;
				}
				return route.fulfill({ json: overview });
			});
			let answersAfter = 0;
			await page.route(/\/api\/comparisons\/(11|90)$/, async (route) => {
				const isAfter = route.request().url().endsWith(`/${AFTER}`);
				const detail = structuredClone(
					momentAnswerOf(`/api/comparisons/${BEFORE}`),
				) as ComparisonDetail;
				if (isAfter && detail.comparison) detail.comparison.n = AFTER;
				if (isAfter) {
					answersAfter += 1;
					if (answersAfter === 1)
						return route.fulfill({ status: 503, body: "busy" });
					await later(1_500);
				} else if (isReplaced) await later(800);
				await route.fulfill({ json: detail }).catch(() => {});
			});
			await page.goto(`${url}#exp:1/compare:${BEFORE}`);
			const cases = page.getByTestId("panel-version").locator(".xp-case");
			await expect(cases.first()).toBeVisible();
			const there = await cases.count();
			await page.evaluate(() => {
				const seen = new Set<number>();
				Object.assign(window, { casesSeen: seen });
				const look = () => {
					seen.add(document.querySelectorAll(".xp-case").length);
					requestAnimationFrame(look);
				};
				look();
			});
			isReplaced = true;
			await expect
				.poll(() => answersAfter, { timeout: 20_000 })
				.toBeGreaterThan(1);
			// the slow answer in, and the older one after it
			await later(2_500);
			expect(
				await page.evaluate(() => [
					...(window as unknown as { casesSeen: Set<number> }).casesSeen,
				]),
			).toEqual([there]);
			await page.goto("about:blank");
		});
});

test("D40: left open on a version, the page opens the next as it starts, Back returns and it stays there; with a pair open it is offered on the top line", async ({
	page,
}) => {
	test.setTimeout(90_000);
	let hasStarted = false;
	const beforeV4 = (answer: string) => {
		const read = JSON.parse(answer) as Partial<ExperimentsOverview>;
		if (hasStarted || !read.experiments) return answer;
		return JSON.stringify({
			...read,
			experiments: read.experiments.map((each) => ({
				...each,
				versions: each.versions.filter(({ name }) => name !== "v4"),
			})),
		});
	};
	await openedOn(
		page,
		async (url) => {
			await page.setViewportSize({ width: 1536, height: 730 });
			// asked again at once, each answer newer: what the bench says when something changed
			let seq = 1;
			await page.route("**/api/live", (route) =>
				route.fulfill({
					contentType: "text/event-stream",
					body: `retry: 300\ndata: {"seq":${seq++}}\n\n`,
				}),
			);
			const row = page.getByTestId("version-v4");
			const offered = page.getByTestId("version-started");
			const line = page.getByTestId("now-line");
			const V4_STARTED =
				/^v4 has started: 12 of 27 replaysfor \d+ h \d+ mingo to v4$/;
			const openedAt = async (address: string) => {
				hasStarted = false;
				await page.goto("about:blank");
				await page.goto(`${url}${address}`);
				await expect(page.getByTestId("version-v3")).toBeAttached();
				await expect(row).toHaveCount(0);
			};

			const panelsTop = () =>
				page
					.locator(".xp-panels")
					.evaluate((panels) => panels.getBoundingClientRect().top);
			await openedAt("#exp:1/v3");
			const topBefore = await panelsTop();
			hasStarted = true;
			await expect(page).toHaveURL(/#exp:1\/v4$/);
			await expect(row).toHaveAttribute("aria-current", "true");
			await row.click();
			await expect(page, "pressed as the page goes there").toHaveURL(
				/#exp:1\/v4$/,
			);
			await page.waitForTimeout(1_000);
			await row.click();
			await expect(page, "pressed later, it closes").toHaveURL(/#exp:1$/);
			await page.goBack();
			await expect(page).toHaveURL(/#exp:1\/v4$/);
			await page.goBack();
			await expect(page).toHaveURL(/#exp:1\/v3$/);
			await page.waitForTimeout(1_000);
			await expect(page, "back on v3 it stays").toHaveURL(/#exp:1\/v3$/);
			// the line speaks of another version than the one open: it ends in the way to it, and nothing under it moves
			await expect(line).toHaveText(V4_STARTED);
			expect(await panelsTop()).toBe(topBefore);

			await openedAt("#exp:1/compare:13/p6");
			hasStarted = true;
			await expect(line).toHaveText(V4_STARTED);
			await expect(page).toHaveURL(/\/p6$/);
			await page.screenshot({
				path: test.info().outputPath("version-offered-1536.png"),
			});
			await page.keyboard.press("Escape");
			await expect(page).toHaveURL(/#exp:1\/compare:13$/);
			await page.waitForTimeout(1_000);
			await expect(page, "a pair closed moves nothing").toHaveURL(
				/#exp:1\/compare:13$/,
			);
			await offered.getByRole("button", { name: "go to v4" }).click();
			await expect(page).toHaveURL(/#exp:1\/v4$/);
			await expect(offered).toHaveCount(0);
		},
		beforeV4,
	);
});
