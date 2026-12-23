import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";

// A version tried under the eyes of who has its panel, its list or the project's experiments open: from before its first
// replay to its result no case, pair, criterion or column shifts by a pixel; the pair open, the order and the scroll stay.
// Positions are read at every frame, not at a few moments chosen.
const fixture = resolve(
	import.meta.dirname,
	"../../gbench/src/instance/slow-try.fixture.ts",
);
const PACE_MS = 60;
// scrollbars drawn, as a person sees them: Chromium headless hides them, and the room they take
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const freePort = () =>
	new Promise<number>((done) => {
		const server = createServer().listen(0, "127.0.0.1", () => {
			const { port } = server.address() as { port: number };
			server.close(() => done(port));
		});
	});

interface Watched {
	/** Every place each thing stood at, by what it is. */
	places: Record<string, string[]>;
	/** Cells that stood under no column's name. */
	strays: string[];
	/** What was said of how far it is, in turn. */
	said: string[];
	/** Every state a cell was in, in turn. */
	cell: string[];
	/** A result shown while its answers were not all in. */
	halves: string[];
	/** On the experiments' list: the best version, then the bar or the result, in turn. */
	line: string[];
	frames: number;
}

/** In the page: where everything stands in that panel or list, at every frame. */
function watch(selector: string) {
	const watched: Watched = {
		places: {},
		strays: [],
		said: [],
		cell: [],
		halves: [],
		line: [],
		frames: 0,
	};
	const add = (list: string[], each: string) => {
		if (list.at(-1) !== each) list.push(each);
	};
	// here, not beside it: this runs in the page
	const NOT_JUDGED_WORDS = "to judge";
	const root = document.querySelector<HTMLElement>(selector);
	const see = () => {
		if (!root) return;
		watched.frames++;
		const frame = root.getBoundingClientRect();
		const put = (key: string, element: Element, isColumn = false) => {
			const { left, top, width, height } = element.getBoundingClientRect();
			const places = watched.places[key] ?? [];
			watched.places[key] = places;
			// a cell is as tall as what it holds: its row says where it stands, the cell its column
			const down = isColumn ? [] : [top + root.scrollTop - frame.top, height];
			const at = [left, width, ...down]
				.map((each) => each.toFixed(1))
				.join(" ");
			if (!places.includes(at)) places.push(at);
		};
		// the one band over the cases: each of its columns in one place, every cell of a pair under one of them
		const band = [
			...root.querySelectorAll(
				'[data-component="CasesBand"] .xp-band-grid > *',
			),
		];
		band.forEach((head, at) => {
			put(`band ${at}`, head);
		});
		const bandLefts = band.map((each) => each.getBoundingClientRect().left);
		for (const row of root.querySelectorAll<HTMLElement>("[data-pair]"))
			for (const cell of row.children) {
				const { left } = cell.getBoundingClientRect();
				if (!bandLefts.some((each) => Math.abs(each - left) < 0.6))
					watched.strays.push(`${row.dataset.pair}: ${cell.textContent}`);
			}
		for (const each of root.querySelectorAll<HTMLElement>(
			"[data-case], [data-pair]",
		)) {
			// a quick look's case stands twice: under the quick look's band with its one pair, under its wave's with the others
			const { case: of, pair, wave } = each.dataset;
			const key = of ? `case ${of}${wave ? ` @${wave}` : ""}` : `pair ${pair}`;
			put(key, each);
			if (pair)
				[...each.children].forEach((cell, at) => {
					// with the judges, one box over the row's cells (SQ11): the cells under it are where they were
					if (!cell.classList.contains("pend")) put(`${key}, cell ${at}`, cell);
				});
		}
		root.querySelectorAll(".dg").forEach((grid, nth) => {
			const heads = [...grid.querySelectorAll(".dg-head > span")];
			heads.forEach((head, at) => {
				put(`grid ${nth}, column ${at}`, head, true);
				for (const name of head.querySelectorAll(".criterion"))
					put(`grid ${nth}, name ${at}`, name);
			});
			const lefts = heads.map((each) => each.getBoundingClientRect().left);
			for (const row of grid.querySelectorAll<HTMLElement>("[data-line]")) {
				const { line } = row.dataset;
				put(`grid ${nth}, row ${line}`, row);
				for (const cell of row.children) {
					const { left } = cell.getBoundingClientRect();
					if (!lefts.some((each) => Math.abs(each - left) < 0.6))
						watched.strays.push(`${line}: ${cell.textContent}`);
				}
			}
		});
		// the track's segments while they are drawn: what they say changes
		root
			.querySelectorAll(".stage-track i, .stage-steps i")
			.forEach((bar, at) => {
				put(`bar ${at}`, bar);
			});
		root.querySelectorAll(".xp-fold").forEach((fold, at) => {
			put(`fold ${at}`, fold);
		});
		for (const row of root.querySelectorAll(
			'[data-component="CriterionGrid"] [data-line]',
		)) {
			const [name, result, ...counts] = [...row.children].map(
				(cell) => cell.textContent ?? "",
			);
			const counted = counts.slice(0, 3).map(Number);
			// SH3-10: a question not judged yet says so in the CLI's words, which is no result: never a half
			// a wave's partial result says too few, or not a verdict, honestly (sequential-testing §2.6): no half either
			if (
				result &&
				result !== NOT_JUDGED_WORDS &&
				!/too few|not a verdict/.test(result) &&
				counted.reduce((sum, n) => sum + n, 0) < 6
			)
				watched.halves.push(`${name}: ${result}`);
		}
		// T50: how far it is, by the stage under way at the version's head, all done once none is (SQ8: no line under the
		// steps): `replaying`, `judging`, `judged`
		const steps = root.querySelector('[data-component="StageSteps"]');
		if (steps) {
			const under = steps.querySelector(":scope > :is(.now, .halt) > b");
			const name = under?.textContent ?? "judged";
			add(watched.said, name.endsWith("replays") ? "replaying" : name);
		}
		const cell = root.querySelector('[data-pair="p1"] .ab');
		if (cell)
			add(
				watched.cell,
				cell.classList.contains("to-come") ? cell.className : "answer",
			);
		const line = root.querySelector(
			'[data-component="ProjectList"] [data-line]',
		);
		if (line) {
			// SQ10: the main question's chart stands between the best and the results
			const [, best, , results] = line.children;
			const bar = results?.querySelector('[data-component="StageTrack"]');
			const isAlone = bar && bar.textContent === results?.textContent;
			add(
				watched.line,
				`${best?.textContent}|${isAlone ? "bar" : results?.textContent}`,
			);
		}
		if (!document.body.dataset.stop) requestAnimationFrame(see);
	};
	(window as unknown as { watched: Watched }).watched = watched;
	see();
}

const watchedIn = (page: Page) =>
	page.evaluate(() => {
		document.body.dataset.stop = "1";
		return (window as unknown as { watched: Watched }).watched;
	});

/** Nothing of it has moved, and it was looked at. */
function expectStill({ places, strays, frames }: Watched) {
	expect(frames).toBeGreaterThan(60);
	expect(Object.keys(places).length).toBeGreaterThan(5);
	expect(Object.entries(places).filter(([, at]) => at.length > 1)).toEqual([]);
	expect(strays).toEqual([]);
}

/** The slow shop on its page; `go`: its version is tried, and, told again, its replays come in. */
async function shopServed(isMixed: boolean, { withLabels = false } = {}) {
	const port = await freePort();
	const server: ChildProcess = spawn(
		"bun",
		[
			fixture,
			String(port),
			String(PACE_MS),
			...(isMixed ? ["mixed"] : []),
			...(withLabels ? ["labels"] : []),
		],
		{
			windowsHide: true,
			stdio: ["pipe", "pipe", "inherit"],
			env: {
				...process.env,
				GBENCH_HOME: mkdtempSync(join(tmpdir(), "gbench-slow-")),
				GBENCH_NO_HUB: "1",
				GBENCH_NO_DISCOVER: "1",
			},
		},
	);
	let said = "";
	server.stdout?.on("data", (data) => {
		said += data;
	});
	const until = (word: string) =>
		expect.poll(() => said, { timeout: 60_000 }).toContain(word);
	await until("ready");
	return {
		address: `http://localhost:${port}/`,
		go: () => server.stdin?.write("go\n"),
		isDone: () => until("done"),
		until,
		stop: () => {
			if (process.platform === "win32" && server.pid)
				spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], {
					windowsHide: true,
				});
			else server.kill("SIGKILL");
		},
	};
}

const SIZES = [
	{ width: 1920, height: 950 },
	{ width: 1536, height: 730 },
	{ width: 820, height: 730 },
];

for (const viewport of SIZES) {
	const { width } = viewport;
	test(`nothing moves in a version's panel from the first replay to the result, at ${width} wide`, async ({
		page,
	}) => {
		test.setTimeout(120_000);
		await page.setViewportSize(viewport);
		// some cases won, some lost: the order of the results is another than the recorded one
		const shop = await shopServed(width === 1536);
		try {
			await page.goto(`${shop.address}#exp:1`);
			await expect(page.getByTestId("version-original")).toBeVisible();
			shop.go();
			await page.getByTestId("version-v1").click({ timeout: 20_000 });
			const panel = page.getByTestId("panel-version");
			// before any replay is in, every case and every pair is there
			await expect(panel.locator("[data-pair]")).toHaveCount(18);
			await page.waitForTimeout(400);
			// how far it is, at the version's head (SQ8: in its box, no line under the steps) and in its row of the list
			await expect(
				page.locator('[data-component="StageSteps"]:visible > .now .count'),
			).toContainText("0 of 18 replays");
			// in its row of the list and at the experiment's head, where they are in sight: the same words
			await expect(
				page.locator('[data-component="StageTrack"]:visible'),
			).toHaveText(
				// the experiment's brief line over its versions leaves the time left to the version's own line (T150)
				// a round in waves: the quick look first, each worked conversation's first case once (SQ11)
				Array(width > 900 ? 2 : 0).fill(
					/^replaying v1 · quick look · 0 of 6 replays(, estimating…)?$/,
				),
			);
			const order = panel.getByLabel("order the cases by");
			if (width === 1920) {
				// a pair opened while it is replayed, and the cases moved to
				await panel.locator('[data-pair="p2"]').click();
				await page.waitForTimeout(400);
				await panel.evaluate((each) => {
					each.scrollTop = 60;
				});
			}
			if (width === 820) await order.selectOption({ label: "name" });
			const scrolled = await panel.evaluate((each) => each.scrollTop);
			await page.evaluate(watch, '[data-pane="version"]');
			// the list beside it, or the case: on a page of its own, so that each is looked at whole
			const beside = await page.context().newPage();
			await beside.setViewportSize(viewport);
			await beside.goto(
				`${shop.address}#exp:1/v1${width === 1920 ? "/p2" : ""}`,
			);
			const pane = width === 1920 ? "case" : "versions";
			const isBeside = width > 900;
			if (isBeside) {
				// by its name, or its number where the name has no room whole
				await expect(
					beside
						.getByTestId(`panel-${pane}`)
						.locator('[data-criterion="clear-to-trade-recruiter"]')
						.first(),
				).toBeAttached();
				await beside.waitForTimeout(600);
				await beside.evaluate(watch, `[data-pane="${pane}"]`);
			}
			shop.go();
			await shop.isDone();
			await expect(panel.locator(".xp-round-time")).toContainText("judged");
			await page.waitForTimeout(700);
			const watched = await watchedIn(page);
			expectStill(watched);
			if (isBeside) expectStill(await watchedIn(beside));
			expect(watched.halves).toEqual([]);
			// each state in its turn, a wave replayed then judged, the next after it; judged once all are
			const states = watched.said;
			expect(states[0]).toBe("replaying");
			expect(states.at(-1)).toBe("judged");
			expect([...new Set(states)].toSorted()).toEqual([
				"judged",
				"judging",
				"replaying",
			]);
			expect(states.filter((each) => each === "judged")).toEqual(["judged"]);
			// hollow until replayed, then its answer; between, one box with the judges, or, a check answered before the judges,
			// each cell to come, either for less than a frame on a fast runner: never back, never twice
			const STEPS = [
				"noise-tip-mark ab out to-come",
				"noise-tip-mark ab to-come pend",
				"noise-tip-mark ab to-come",
				"answer",
			];
			expect(watched.cell[0]).toBe(STEPS[0]);
			expect(watched.cell.at(-1)).toBe("answer");
			expect(watched.cell.map((each) => STEPS.indexOf(each))).toEqual(
				watched.cell
					.map((each) => STEPS.indexOf(each))
					.toSorted((one, other) => one - other),
			);
			expect(await panel.evaluate((each) => each.scrollTop)).toBe(scrolled);
			await expect(order.locator("option:checked")).toHaveText(
				width === 820 ? "name" : "recorded",
			);
			if (width === 1920) {
				const shownRow = panel.locator('[data-pair="p2"][aria-pressed="true"]');
				await expect(shownRow).toBeVisible();
				// the pair shown stands clear of the band over the cases
				const [row, over] = await Promise.all([
					shownRow.boundingBox(),
					panel.locator('[data-component="CasesBand"]').boundingBox(),
				]);
				expect((row?.y ?? 0) + 0.5).toBeGreaterThanOrEqual(
					(over?.y ?? 0) + (over?.height ?? 0),
				);
			}
			if (width === 1536) {
				// opened again, it goes by its results
				const names = () =>
					panel
						.locator("[data-case]")
						.evaluateAll((all) =>
							all.map((each) => (each as HTMLElement).dataset.case),
						);
				const recorded = await names();
				await page.getByRole("button", { name: "close the version" }).click();
				await page.getByTestId("version-v1").click();
				await expect(order.locator("option:checked")).toHaveText(
					"clear-to-trade-recruiter",
				);
				expect(await names()).not.toEqual(recorded);
				// in the pick's order a quick look's case stands under two bands; by its results, once
				expect((await names()).toSorted()).toEqual(
					[...new Set(recorded)].toSorted(),
				);
				// a pair opened narrows the panel and its title takes a second line: it stays whole
				await page.setViewportSize({ width: 1200, height: 730 });
				await page.waitForTimeout(400);
				const title = panel.locator("h2");
				// whether it takes that second line is the fonts' (Windows' wrap, a Linux runner's may not, T91): it is never clipped
				const clipped = () =>
					title.evaluate(
						(each) =>
							each.scrollHeight > each.clientHeight ||
							each.scrollWidth > each.clientWidth,
					);
				// the row opened stays in sight (T50: the stage over the cases puts it under the fold at 730 high)
				const row = panel.locator("[data-pair]").nth(1);
				await row.click();
				await expect(page.getByTestId("panel-case")).toBeVisible();
				await page.waitForTimeout(400);
				expect(await clipped()).toBe(false);
				await expect(row).toBeInViewport();
			}
		} finally {
			shop.stop();
		}
	});
}

for (const viewport of SIZES.slice(0, 2))
	test(`nothing moves in the list of versions nor of experiments, from at rest to the result, at ${viewport.width} wide`, async ({
		page,
	}) => {
		test.setTimeout(120_000);
		await page.setViewportSize(viewport);
		const shop = await shopServed(false);
		try {
			await page.goto(`${shop.address}#experiments`);
			await expect(page.getByTestId("experiment-line-1")).toBeVisible();
			const versions = await page.context().newPage();
			await versions.setViewportSize(viewport);
			await versions.goto(`${shop.address}#exp:1`);
			await expect(versions.getByTestId("version-original")).toBeVisible();
			await page.waitForTimeout(600);
			// at rest neither says that it runs
			for (const each of [page, versions])
				await expect(each.locator(".xp")).not.toContainText("running");
			await page.evaluate(watch, ".xp-list");
			await versions.evaluate(watch, '[data-pane="versions"]');
			shop.go();
			await expect(versions.getByTestId("version-v1")).toBeVisible({
				timeout: 20_000,
			});
			// its row has joined: from here on every row stays too
			await versions.evaluate(() => {
				document.body.dataset.stop = "1";
			});
			const joined = await watchedIn(versions);
			const columnsIn = ({ places }: Watched) =>
				Object.entries(places).filter(([key]) => key.includes("column"));
			await versions.waitForTimeout(200);
			await versions.evaluate(() => {
				delete document.body.dataset.stop;
			});
			await versions.evaluate(watch, '[data-pane="versions"]');
			shop.go();
			await shop.isDone();
			await expect(versions.getByTestId("version-v1")).toContainText("▲");
			await page.waitForTimeout(700);
			const [list, rows] = [await watchedIn(page), await watchedIn(versions)];
			expectStill(list);
			expectStill(rows);
			// the columns stood there before it joined, each in one place
			for (const [key, at] of columnsIn(joined))
				expect([key, at]).toEqual([key, rows.places[key]]);
			// the bar alone while it is under way; the best and its result together, at the end
			expect(list.line).toEqual([
				"|nothing better yet",
				"|bar",
				// SQ10 P6: the held-back confirmations finish may still make, as show exp:N says them
				"v1|▲ clear-to-trade-recruiterconfirmations left: 1",
			]);
		} finally {
			shop.stop();
		}
	});

test("a version's panel at its narrowest: its cases and its results go sideways in their own box, to the last column, nothing clipped", async ({
	page,
}) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1536, height: 730 });
	const shop = await shopServed(true);
	try {
		await page.goto(`${shop.address}#exp:1`);
		shop.go();
		shop.go();
		await shop.isDone();
		await page.getByTestId("version-v1").click();
		const panel = page.getByTestId("panel-version");
		await expect(panel.locator("[data-pair]")).toHaveCount(18);
		// dragged to its narrowest, then by the keyboard as far as it goes
		const grip = page.locator(".xp-grip");
		const box = await grip.boundingBox();
		if (box) {
			await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
			await page.mouse.down();
			await page.mouse.move(1530, box.y + box.height / 2, { steps: 8 });
			await page.mouse.up();
		}
		await grip.focus();
		for (let at = 0; at < 30; at++) await page.keyboard.press("ArrowRight");
		await page.waitForTimeout(300);
		// the panel itself never goes sideways: what is wider does, within its own box
		expect(
			await panel.evaluate((each) => each.scrollWidth - each.clientWidth),
		).toBeLessThanOrEqual(1);
		const results = panel.locator('[data-component="CriterionGrid"]');
		expect(
			await results.evaluate(
				(each) =>
					each.scrollWidth <= each.clientWidth + 1 ||
					getComputedStyle(each).overflowX === "auto",
			),
		).toBe(true);
		// the cases' own bar, at the panel's foot, brings their last column whole into view, names over their cells
		await panel.locator("[data-case]").first().scrollIntoViewIfNeeded();
		const bar = panel.getByTestId("cases-sideways");
		await expect(bar).toBeInViewport();
		// flush on the panel's foot while cases go on past it: nothing of them shows under it
		expect(
			await panel.evaluate((each) => {
				const foot =
					each.getBoundingClientRect().top + each.clientTop + each.clientHeight;
				const [under, list] = ['[data-testid="cases-sideways"]', ".plist"].map(
					(one) =>
						(each.querySelector(one) as HTMLElement).getBoundingClientRect(),
				);
				return {
					isFlush: Math.abs((under?.bottom ?? 0) - foot) < 1,
					isListPastIt: (list?.bottom ?? 0) > foot,
				};
			}),
		).toEqual({ isFlush: true, isListPastIt: true });
		await bar.evaluate((each) => {
			each.scrollLeft = each.scrollWidth;
		});
		await page.waitForTimeout(200);
		const seen = await panel.evaluate((each) => {
			const list = each.querySelector(".plist") as HTMLElement;
			const frame = list.getBoundingClientRect();
			const head = each.querySelector(".xp-band-grid") as HTMLElement;
			const last = head.lastElementChild as HTMLElement;
			const name = head.children[head.children.length - 2] as HTMLElement;
			const cell = each.querySelector(
				"[data-pair] .ab:last-child",
			) as HTMLElement;
			const at = last.getBoundingClientRect();
			const [named, under] = [name, cell].map((one) =>
				one.getBoundingClientRect(),
			);
			return {
				isInside: at.left >= frame.left - 1 && at.right <= frame.right + 1,
				isAligned: Math.abs((named?.left ?? 0) - (under?.left ?? 0)) < 1,
				isAtEnd: list.scrollLeft + list.clientWidth >= list.scrollWidth - 1,
				isWide: list.scrollWidth > list.clientWidth,
			};
		});
		expect(seen).toEqual({
			isInside: true,
			isAligned: true,
			isAtEnd: true,
			isWide: true,
		});
		// back to the start, then the last criterion's name reached by Tab: the cases follow the band, it stays over its cells
		await bar.evaluate((each) => {
			each.scrollLeft = 0;
		});
		await page.waitForTimeout(100);
		await panel.locator('[data-component="CasesBand"] .term').last().focus();
		await page.waitForTimeout(200);
		expect(
			await panel.evaluate((each) => {
				const term = each.querySelector(
					'[data-component="CasesBand"] .xp-band-grid > :nth-last-child(2)',
				) as HTMLElement;
				const cell = each.querySelector(
					"[data-pair] .ab:last-child",
				) as HTMLElement;
				const list = each.querySelector(".plist") as HTMLElement;
				return {
					isAligned:
						Math.abs(
							term.getBoundingClientRect().left -
								cell.getBoundingClientRect().left,
						) < 1,
					// brought into sight, by a move where it was past the box's edge
					isInSight:
						term.getBoundingClientRect().right <=
						list.getBoundingClientRect().right + 1,
				};
			}),
		).toEqual({ isAligned: true, isInSight: true });
		// back to the first by Shift+Tab: each name reached stands clear of the lead held over the cases' names
		const terms = panel.locator('[data-component="CasesBand"] .term');
		for (let at = (await terms.count()) - 2; at >= 0; at--) {
			await page.keyboard.press("Shift+Tab");
			await page.waitForTimeout(100);
			expect(
				await terms.nth(at).evaluate((term) => {
					const lead = term
						.closest(".xp-band-grid")
						?.querySelector(".pid") as HTMLElement;
					return {
						isFocused: document.activeElement === term,
						isClear:
							term.getBoundingClientRect().left >=
							lead.getBoundingClientRect().right - 0.5,
					};
				}),
			).toEqual({ isFocused: true, isClear: true });
		}
	} finally {
		shop.stop();
	}
});

for (const [width, height] of [
	[1920, 950],
	[1536, 730],
] as const)
	test(`the cases' one band stays at the panel's top over its columns, pair open or not, light and dark, at ${width} wide; narrow, their numbers`, async ({
		page,
	}) => {
		test.setTimeout(120_000);
		await page.setViewportSize({ width, height });
		const shop = await shopServed(true);
		try {
			await page.goto(`${shop.address}#exp:1`);
			shop.go();
			shop.go();
			await shop.isDone();
			await page.getByTestId("version-v1").click();
			const panel = page.getByTestId("panel-version");
			await expect(panel.locator("[data-pair]")).toHaveCount(18);
			/** Scrolled down into the cases: the band at the panel's top once scrolled past its place, each column over its cells. */
			const bandRead = () =>
				panel.evaluate((each) => {
					const band = each.querySelector(
						'[data-component="CasesBand"]',
					) as HTMLElement;
					const top = each.getBoundingClientRect().top + each.clientTop;
					each.scrollTop = 0;
					const place = band.getBoundingClientRect().top - top;
					each.scrollTop = place + 200;
					// where it stands: at its place moved up by the scroll, held at the top once past it
					const isSticky =
						Math.abs(
							band.getBoundingClientRect().top -
								top -
								Math.max(0, place - each.scrollTop),
						) < 1;

					const heads = [...band.querySelectorAll(".xp-band-grid > *")].map(
						(head) => head.getBoundingClientRect().left,
					);
					const row = [
						...each.querySelectorAll<HTMLElement>("[data-pair]"),
					].find(
						(one) =>
							one.getBoundingClientRect().top >
							band.getBoundingClientRect().bottom,
					);
					const cells = [...(row?.children ?? [])].map(
						(cell) => cell.getBoundingClientRect().left,
					);
					return {
						isAtTop: isSticky,
						isPast: each.scrollTop > place,
						isAligned:
							cells.length > 0 &&
							cells.every(
								(left, at) => Math.abs(left - (heads[at] ?? -99)) < 0.5,
							),
						numbers: band.querySelectorAll(".criterion-n.alone").length,
						head: each.querySelector<HTMLElement>(".xp-case-head")
							?.offsetHeight,
					};
				});
			for (const colorScheme of ["light", "dark"] as const) {
				await page.emulateMedia({ colorScheme });
				await page.waitForTimeout(200);
				// names this long are never broken (T27) and do not stand whole beside four columns: their numbers
				expect(await bandRead()).toMatchObject({
					isAtTop: true,
					isAligned: true,
					numbers: 4,
					// the head in two lines, its business case under its name (sequential-testing §4.1 item 6)
					head: 46,
				});
				await panel.locator("[data-pair]").nth(1).click();
				await expect(page.getByTestId("panel-case")).toBeVisible();
				await page.waitForTimeout(300);
				expect(await bandRead()).toMatchObject({
					isAtTop: true,
					isAligned: true,
					numbers: 4,
				});
				await page.getByRole("button", { name: "close the case" }).click();
				await page.waitForTimeout(300);
			}
			// dragged as narrow as it goes: their numbers, the same the results give them, still over their cells
			const grip = page.locator(".xp-grip").first();
			await grip.focus();
			for (let at = 0; at < 40; at++) await page.keyboard.press("ArrowRight");
			await page.waitForTimeout(300);
			// at 1536 the cases go on past the panel's foot: the band is held at its top, not merely in its place
			expect(await bandRead()).toMatchObject({
				isAtTop: true,
				isAligned: true,
				numbers: 4,
				...(width === 1536 ? { isPast: true } : {}),
			});
		} finally {
			shop.stop();
		}
	});

test("a narrow list of versions names its criteria by their numbers, the same the results table gives them", async ({
	page,
}) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1920, height: 950 });
	const shop = await shopServed(false);
	try {
		await page.goto(`${shop.address}#exp:1`);
		// V2-9: the first Tab stop skips the menu and its graphs, straight to the content
		await expect(page.getByTestId("skip-to-content")).toBeAttached();
		await page.keyboard.press("Tab");
		await expect(page.getByTestId("skip-to-content")).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(page.locator("main.main")).toBeFocused();
		shop.go();
		shop.go();
		await shop.isDone();
		await page.getByTestId("version-v1").click();
		const heads = page.locator(
			'[data-pane="versions"] .dg-head [data-criterion]',
		);
		const headsNow = () =>
			heads.evaluateAll((all) =>
				all.map((each) => [
					(each as HTMLElement).dataset.criterion,
					each.textContent,
				]),
			);
		// as the list opens, names this long have no room whole on one line (T27): their numbers
		const opened = await headsNow();
		const grip = page.locator(".xp-grip");
		await grip.focus();
		// widened, their identifiers, whole
		for (let at = 0; at < 40; at++) await page.keyboard.press("ArrowRight");
		await page.waitForTimeout(300);
		const named = await headsNow();
		expect(named.every(([, text]) => !/^\d+$/.test(text ?? ""))).toBe(true);
		await grip.focus();
		for (let at = 0; at < 70; at++) await page.keyboard.press("ArrowLeft");
		await page.waitForTimeout(300);
		const numbered = await headsNow();
		const inPanel = await page
			.locator(
				'[data-pane="version"] [data-component="CriterionGrid"] [data-criterion]',
			)
			.evaluateAll((all) =>
				Object.fromEntries(
					all.map((each) => [
						(each as HTMLElement).dataset.criterion,
						each.querySelector(".criterion-n")?.textContent,
					]),
				),
			);
		expect(numbered.length).toBe(named.length);
		for (const [name, text] of numbered) {
			expect(text).toMatch(/^\d+$/);
			expect([name, text]).toEqual([name, inPanel[name ?? ""]]);
		}
		// as wide again, the same heads again
		await grip.dblclick();
		await page.waitForTimeout(300);
		expect(await headsNow()).toEqual(opened);
		// V2-7: Esc back up to the experiments' list puts the keyboard on the experiment's row again
		for (let at = 0; at < 3; at++) {
			if (await page.getByTestId("experiment-line-1").isVisible()) break;
			await page.keyboard.press("Escape");
			await page.waitForTimeout(200);
		}
		await expect(page.getByTestId("experiment-line-1")).toBeFocused();
	} finally {
		shop.stop();
	}
});

test("a version set aside stays in its place in the list, greyed, its marks kept, a quiet tag saying so; brought back, only its tone changes", async ({
	page,
}) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1920, height: 950 });
	const shop = await shopServed(false);
	try {
		await page.goto(`${shop.address}#exp:1`);
		shop.go();
		shop.go();
		await shop.isDone();
		const row = page.getByTestId("version-v1");
		await expect(row).toContainText("▲");
		// where the row stands in a frame drawn, never between a change and the frame that lays it out (a read in between
		// saw the panel's narrow layout at the list's full width: a row 26 px taller, CI 51278280385)
		const where = () =>
			row.evaluate(
				(each) =>
					new Promise<string>((done) =>
						requestAnimationFrame(() =>
							requestAnimationFrame(() => {
								const { left, top, width, height } =
									each.getBoundingClientRect();
								done([left, top, width, height].map(Math.round).join(" "));
							}),
						),
					),
			);
		const before = await where();
		const marks = await row.locator(".dg-mark").allTextContents();
		shop.go();
		await shop.until("aside");
		const tag = row.getByText("set aside", { exact: true });
		await expect(tag).toBeVisible();
		await expect(tag).toHaveAttribute(
			"title",
			"Set aside: not judged again. Its results are from questions 1.",
		);
		await expect(row).toHaveClass(/quiet/);
		expect(
			await row.evaluate(
				(each) => getComputedStyle(each.children[0] as Element).opacity,
			),
		).toBe("0.5");
		expect(await row.locator(".dg-mark").allTextContents()).toEqual(marks);
		expect(await where()).toBe(before);
		// opened as before
		await row.click();
		await expect(page.getByTestId("panel-version")).toBeVisible();
		await page.goto(`${shop.address}#exp:1`);
		await expect(row).toBeVisible();
		const opened = await where();
		shop.go();
		await shop.until("back");
		await expect(tag).toHaveCount(0);
		await expect(row).not.toHaveClass(/quiet/);
		expect(await where()).toBe(opened);
	} finally {
		shop.stop();
	}
});

for (const [width, height] of [
	[1920, 950],
	[1536, 730],
] as const)
	test(`W-15..W-18: a version still judging and one judged have the same head, row for row, at ${width} wide`, async ({
		page,
	}) => {
		test.setTimeout(150_000);
		await page.setViewportSize({ width, height });
		// D2-1: the pairs to label offered while the second version judges, as a real project's draw
		const shop = await shopServed(false, { withLabels: true });
		try {
			await page.goto(`${shop.address}#exp:1`);
			shop.go();
			shop.go();
			await shop.isDone();
			for (const word of ["aside", "back", "second"]) {
				shop.go();
				await shop.until(word);
			}
			await page.getByTestId("version-v2").click({ timeout: 30_000 });
			const panel = page.getByTestId("panel-version");
			const standing = panel.locator(".xp-round-time");
			// W-15: judges asked, none answered yet: started, never judged
			await expect(standing).toContainText(/^started \S/, {
				timeout: 60_000,
			});
			const read = async () => {
				await page.mouse.move(0, 0);
				await page.waitForTimeout(300);
				return panel.evaluate((root) => {
					const frame = root.getBoundingClientRect();
					const at = (selector: string) => {
						const each = root.querySelector(selector);
						if (!each) return `${selector}: none`;
						const { left, top, width, height } = each.getBoundingClientRect();
						return [left, top + root.scrollTop - frame.top, width, height]
							.map((n) => n.toFixed(1))
							.join(" ");
					};
					const bottomOf = (selector: string) =>
						root.querySelector(selector)?.getBoundingClientRect().bottom ?? 0;
					const topOf = (selector: string) =>
						root.querySelector(selector)?.getBoundingClientRect().top ?? 0;
					return {
						rows: [
							'[data-component="VersionHead"]',
							".xp-sub",
							'[data-component="StageSteps"]',
							'[data-component="CriterionGrid"]',
						].map(at),
						// W-16: the table directly under the stage, no room kept for a summary
						gap:
							topOf('[data-component="CriterionGrid"]') -
							bottomOf('[data-component="StageSteps"]'),
						summaries: root.querySelectorAll('[data-component="VerdictLine"]')
							.length,
						// W-17: the pane as wide inside whether it scrolls or not
						inside: [frame.left, root.clientWidth].map((n) => n.toFixed(1)),
						// W-18: every link of the head drawn alike, away from focus and hover
						links: [...root.querySelectorAll(".xp-sub .xp-link")].map(
							(link) =>
								`${getComputedStyle(link).textDecorationLine} ${getComputedStyle(link).color}`,
						),
						standing: root.querySelector(".xp-round-time")?.textContent ?? "",
						// D2-1: the pairs to label, offered once a version is judged
						toLabel:
							[...root.querySelectorAll(".xp-sub .xp-link")]
								.map((link) => link.textContent ?? "")
								.find((words) => words.endsWith("to label")) ?? "",
					};
				});
			};
			const judging = await read();
			// D2-1: the pairs to label offered now, as when a version is judged: the head holds their place already
			shop.go();
			await shop.until("labelled");
			await expect(panel.getByText(/^\d+ pairs? to label$/)).toBeVisible();
			const labelled = await read();
			expect(judging.toLabel).toBe("");
			expect(labelled.rows).toEqual(judging.rows);
			await panel.getByRole("button", { name: "previous version" }).click();
			await expect(standing).toContainText(/^judged \S/);
			const judged = await read();
			expect(judging.summaries).toBe(0);
			expect(judged.summaries).toBe(0);
			expect(judging.rows.filter((each) => each.endsWith("none"))).toEqual([]);
			expect(judged.rows).toEqual(judging.rows);
			expect(judging.gap).toBeLessThanOrEqual(16);
			expect(judged.inside).toEqual(judging.inside);
			expect(judging.links.length).toBeGreaterThan(0);
			expect(new Set([...judging.links, ...judged.links]).size).toBe(1);
			expect(judged.links[0]).toMatch(/^none /);
			expect(judged.toLabel).toMatch(/^\d+ pairs? to label$/);
		} finally {
			shop.stop();
		}
	});

for (const [width, height] of [
	[1920, 950],
	[1536, 730],
] as const)
	test(`a version's verdict is read without pointing, light and dark, at ${width} wide`, async ({
		page,
	}) => {
		test.setTimeout(120_000);
		await page.setViewportSize({ width, height });
		const shop = await shopServed(true);
		try {
			await page.goto(`${shop.address}#exp:1`);
			shop.go();
			shop.go();
			await shop.isDone();
			await page.getByTestId("version-v1").click();
			const panel = page.getByTestId("panel-version");
			await expect(panel.locator("[data-pair]")).toHaveCount(18);
			const read = () =>
				page.evaluate(() => {
					const textOf = (selector: string) =>
						document.querySelector(selector)?.textContent ?? "";
					const lightness = (cell: Element | null) => {
						const [r = 0, g = 0, b = 0] = (cell
							? getComputedStyle(cell).backgroundColor
							: ""
						)
							.match(/\d+/g)
							?.map(Number) ?? [0, 0, 0];
						return 0.2126 * r + 0.7152 * g + 0.0722 * b;
					};
					return {
						inList: textOf(
							'[data-testid="version-v1"] [data-component="VerdictLine"]',
						),
						atHead: textOf(
							'[data-testid="panel-version"] [data-component="VerdictLine"]',
						),
						cases: [
							textOf('[data-pane="versions"] .xp-sub'),
							textOf('[data-testid="panel-version"] .cases-h'),
						],
						results: textOf(
							'[data-testid="panel-version"] [data-component="CriterionGrid"]',
						),
						// T46: the results table whole in its panel, never its own sideways box
						resultsOver: (() => {
							const grid = document.querySelector(
								'[data-testid="panel-version"] [data-component="CriterionGrid"]',
							);
							return grid ? grid.scrollWidth - grid.clientWidth : -1;
						})(),
						// and no cell of it holds more than it shows
						cut: [
							...document.querySelectorAll(
								'[data-testid="panel-version"] [data-component="CriterionGrid"] .dg-row > *',
							),
						]
							.filter((cell) => cell.scrollWidth > cell.clientWidth + 1)
							.map((cell) => cell.textContent),
						// an identifier on more than one line is broken
						broken: [
							...document.querySelectorAll('[data-component="CriterionName"]'),
						]
							.filter((name) => name.getClientRects().length > 1)
							.map((name) => name.textContent),
						sides: textOf('[data-component="CasesBand"] .pid'),
						graded: [...document.querySelectorAll(".ab")]
							.map((cell) => cell.textContent ?? "")
							.filter((words) => words.includes("→")).length,
						// better, then same: told apart by lightness, not hue alone
						fills: [
							lightness(document.querySelector(".ab.b")),
							lightness(document.querySelector(".ab.t")),
						],
					};
				});
			for (const colorScheme of ["light", "dark"] as const) {
				await page.emulateMedia({ colorScheme });
				await page.waitForTimeout(200);
				const seen = await read();
				// T14, T51: the shop's result lies inside the original's own spread, so it can't tell, the CLI's word (W-8)
				// in the list, brief (T46): the spread on its tooltip, its figure inside it said plainly (W-9)
				expect(seen.inList).toMatch(
					/^~ .* on (?:[a-z-]+|question \d+), can't tell · must not get worse: /,
				);
				// W-16: the head says no result of its own, the table under it does
				expect(seen.atHead).toBe("");
				expect(seen.resultsOver).toBeLessThanOrEqual(1);
				expect(seen.cut).toEqual([]);
				// SQ10: the Confidence interval at every width, its words beside or over its graph; its header stays (D2-9)
				expect(seen.results).toContain("Confidence interval");
				expect(seen.results).toMatch(/[+−]?\d+ to [+−]?\d+/);
				// one unit beside those held back: conversations, as every verb counts them
				expect(seen.cases[0]).toMatch(/\d+ conversations \(\+\d+ held back\)/);
				expect(seen.cases[1]).toMatch(/\d+ cases · \d+ replays? each/);
				expect(seen.results).toContain("To improve");
				expect(seen.results).toContain("Must not get worse");
				expect(seen.results).not.toContain("%");
				expect(seen.broken).toEqual([]);
				expect(seen.sides).toContain("original → v1");
				expect(seen.graded).toBeGreaterThan(0);
				// in light, where the two were alike; dark tells them apart by hue, as before
				const [better = 0, same = 0] = seen.fills;
				if (colorScheme === "light") expect(same - better).toBeGreaterThan(12);
			}
			// a pair open: the results table still whole in the narrower panel, light and dark
			await panel.locator("[data-pair]").first().click();
			await expect(page.getByTestId("panel-case")).toBeVisible();
			for (const colorScheme of ["light", "dark"] as const) {
				await page.emulateMedia({ colorScheme });
				await page.waitForTimeout(300);
				const seen = await read();
				expect(
					seen.resultsOver,
					`pair open, ${colorScheme}`,
				).toBeLessThanOrEqual(1);
				expect(seen.cut, `pair open, ${colorScheme}`).toEqual([]);
				await page.screenshot({
					path: test
						.info()
						.outputPath(`results-pair-${width}-${colorScheme}.png`),
				});
			}
		} finally {
			shop.stop();
		}
	});

test("twelve criteria, a pair open at 1536: every case's cell in sight, its answer short, nothing sideways", async ({
	page,
}) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1536, height: 730 });
	const shop = await shopServed(true);
	try {
		// the shop's four criteria three times over, as a real project's twelve
		const thrice = <Each extends { reading: string }>(all: Each[]) =>
			[1, 2, 3].flatMap((at) =>
				all.map((each) => ({ ...each, reading: `${each.reading}-${at}` })),
			);
		await page.route("**/api/comparisons/*", async (route) => {
			const answer = await route.fetch();
			const detail = await answer.json();
			for (const pair of detail.pairs) pair.readings = thrice(pair.readings);
			await route.fulfill({ response: answer, json: detail });
		});
		await page.goto(`${shop.address}#exp:1`);
		shop.go();
		shop.go();
		await shop.isDone();
		await page.getByTestId("version-v1").click();
		const panel = page.getByTestId("panel-version");
		await expect(panel.locator("[data-pair]")).toHaveCount(18);
		await panel.locator("[data-pair]").nth(1).click();
		await expect(page.getByTestId("panel-case")).toBeVisible();
		await page.waitForTimeout(300);
		const seen = await panel.evaluate((each) => {
			const list = each.querySelector(".plist") as HTMLElement;
			const row = each.querySelector("[data-pair]") as HTMLElement;
			return {
				cells: row.querySelectorAll(".ab").length,
				isSideways: list.scrollWidth > list.clientWidth + 1,
				short: [...row.querySelectorAll(".ab")].every(
					(cell) => !(cell.textContent ?? "").includes(" "),
				),
				titled: (row.querySelector(".ab") as HTMLElement).title.length > 0,
			};
		});
		expect(seen).toEqual({
			cells: 12,
			isSideways: false,
			short: true,
			titled: true,
		});
	} finally {
		shop.stop();
	}
});

test("the bench stopped: the experiment open stays in place, dimmed, under the banner; before its first answer the rail claims nothing", async ({
	page,
}) => {
	test.setTimeout(120_000);
	const shop = await shopServed(false);
	try {
		await page.setViewportSize({ width: 1536, height: 730 });
		// the state answered late: the rail, a menu, shows nothing new while it reads (0.3.0), never "No budget", "no graph attached yet", "no server attached" (V2-10)
		await page.route("**/api/state", async (route) => {
			await new Promise((done) => setTimeout(done, 3_000));
			await route.fallback();
		});
		await page.goto(`${shop.address}#exp:1`);
		const rail = page.getByTestId("sources-line").locator("..");
		await expect(page.getByTestId("theme-toggle")).toBeVisible();
		await expect(page.getByTestId("rail-reading")).toHaveCount(0);
		for (const claim of [
			"No budget",
			"no graph attached yet",
			"no server attached",
		])
			await expect(rail).not.toContainText(claim);
		await page.unrouteAll();
		const list = page.getByTestId("version-original");
		await expect(list).toBeVisible({ timeout: 15_000 });
		const before = await list.boundingBox();
		shop.stop();
		await expect(page.getByTestId("disconnected-banner")).toBeVisible({
			timeout: 15_000,
		});
		// V2-11: the banner a line, the experiment where it was, dimmed
		const banner = await page.getByTestId("disconnected-banner").boundingBox();
		expect(banner?.height).toBeLessThan(60);
		await expect(list).toBeVisible();
		const after = await list.boundingBox();
		expect(after?.x).toBe(before?.x);
		expect(
			await page
				.locator("main > .xp")
				.evaluate((each) => getComputedStyle(each).opacity),
		).toBe("0.55");
	} finally {
		shop.stop();
	}
});

test("at a phone's width an experiment opened by its address: what each version changed reads at the list's width, no ring nor tip unasked; Enter on its row still gives the keys (D1-8, D1-12, D1-4)", async ({
	page,
}) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 390, height: 844 });
	const shop = await shopServed(false);
	try {
		await page.goto(`${shop.address}#exp:1`);
		shop.go();
		shop.go();
		await shop.isDone();
		const list = page.locator('[data-component="VersionList"]');
		const what = page.getByTestId("version-v1").locator(".xp-what");
		await expect(what).toBeVisible();
		// D1-12: opened by its address, nothing is focused for the person, no ring drawn, no tip over the crumbs
		expect(
			await page.evaluate(() =>
				document.activeElement?.closest('[data-component="Crumbs"]')
					? document.activeElement.matches(":focus-visible")
					: false,
			),
		).toBe(false);
		await expect(page.locator('[data-component="cell-overflow"]')).toBeHidden();
		// D1-8: what changed takes most of the list's width, a line and not a word or two; nothing goes sideways
		const [whatWidth, listWidth] = await Promise.all([
			what.evaluate((each) => each.getBoundingClientRect().width),
			list.evaluate((each) => each.clientWidth),
		]);
		expect(whatWidth).toBeGreaterThanOrEqual(listWidth * 0.6);
		expect(
			await list.evaluate((each) => each.scrollWidth - each.clientWidth),
		).toBeLessThanOrEqual(1);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth - innerWidth,
			),
		).toBeLessThanOrEqual(0);
		const here = page.locator(
			'[data-component="Crumbs"] [aria-current="page"]',
		);
		// D1-12: opened from the list by its address, the keys on nothing of it, the crumb not taking them
		await page.evaluate(() => {
			location.hash = "#experiments";
		});
		await expect(page.getByTestId("experiment-line-1")).toBeVisible();
		await page.evaluate(() => {
			(document.activeElement as HTMLElement | null)?.blur();
			location.hash = "#exp:1";
		});
		await expect(page.getByTestId("experiment-page")).toBeVisible();
		await expect(here).not.toBeFocused();
		// D1-4 kept: back on the list, Enter on its row puts the keys on the crumb, its ring shown, no tip over the crumbs
		for (let at = 0; at < 3; at++) {
			if (await page.getByTestId("experiment-line-1").isVisible()) break;
			await page.keyboard.press("Escape");
			await page.waitForTimeout(200);
		}
		await page.getByTestId("experiment-line-1").focus();
		await page.keyboard.press("Enter");
		await expect(here).toBeFocused();
		expect(await here.evaluate((on) => on.matches(":focus-visible"))).toBe(
			true,
		);
		await expect(page.locator('[data-component="cell-overflow"]')).toBeHidden();
	} finally {
		shop.stop();
	}
});
