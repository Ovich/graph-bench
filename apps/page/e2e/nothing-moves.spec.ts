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
/** The pace of a test that looks only once the version is done: nothing of what comes in is watched. */
const UNWATCHED_MS = 2;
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
	/** A result shown before any case counted. */
	unfounded: string[];
	frames: number;
}

/** In the page: where everything stands in that panel or list, at every frame. */
function watch(selector: string) {
	const watched: Watched = {
		places: {},
		strays: [],
		said: [],
		cell: [],
		unfounded: [],
		frames: 0,
	};
	const add = (list: string[], each: string) => {
		if (list.at(-1) !== each) list.push(each);
	};
	// here, not beside it: this runs in the page
	const NO_RESULT = ["· not judged", "· judging"];
	const root = document.querySelector<HTMLElement>(selector);
	const see = () => {
		if (!root) return;
		watched.frames++;
		const frame = root.getBoundingClientRect();
		const offer = root.querySelector('[data-component="MoreCases"]');
		const offerTakes = offer
			? offer.getBoundingClientRect().height +
				Number.parseFloat(getComputedStyle(offer).marginBottom)
			: 0;
		const put = (
			key: string,
			element: Element,
			isColumn = false,
			/** Its room is up to this one's end. */
			last = element,
		) => {
			const { left, top, height } = element.getBoundingClientRect();
			const width = last.getBoundingClientRect().right - left;
			const places = watched.places[key] ?? [];
			watched.places[key] = places;
			// a cell is as tall as what it holds: its row says where it stands, the cell its column
			const isUnder =
				offer &&
				offer.compareDocumentPosition(element) &
					Node.DOCUMENT_POSITION_FOLLOWING;
			const down = isColumn
				? []
				: [
						top + root.scrollTop - frame.top - (isUnder ? offerTakes : 0),
						height,
					];
			// more cases are offered over the cases once no wave runs: what is under goes down that once (runs-cases-waves#D37)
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
			const { case: of, pair } = each.dataset;
			const key = of ? `case ${of}` : `pair ${pair}`;
			put(key, each);
			if (!pair) continue;
			// one cell over its questions gives way to theirs, in the very same room
			const [name, first] = each.children;
			if (name) put(`${key}, its name`, name);
			if (first)
				put(
					`${key}, its answers`,
					first,
					false,
					each.lastElementChild ?? first,
				);
			if (each.children.length > 2)
				[...each.children].slice(1).forEach((cell, at) => {
					put(`${key}, answer ${at + 1}`, cell);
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
		root.querySelectorAll(".case-cover").forEach((cover, at) => {
			put(`squares ${at}`, cover);
		});
		root
			.querySelectorAll(".version-says > *, .version-chart, .version-axis > *")
			.forEach((part, at) => {
				put(`list ${at}`, part);
			});
		root.querySelectorAll(".xp-fold").forEach((fold, at) => {
			put(`fold ${at}`, fold);
		});
		for (const row of root.querySelectorAll(
			'[data-component="CriterionGrid"] [data-line]',
		)) {
			const [name, result, ...counts] = [...row.children]
				.filter((cell) => !cell.querySelector(".answered-by"))
				.map((cell) => cell.textContent ?? "");
			// with the least room the counts are not drawn: nothing to hold the word against
			if (!/Worse/.test(row.closest(".dg")?.textContent ?? "")) continue;
			const counted = counts.slice(0, 3).map(Number);
			// SH3-10: a question not judged yet, or being judged, says so, which is no result: one is read from its first answer on
			if (result && !NO_RESULT.includes(result) && counted.every((n) => !n))
				watched.unfounded.push(`${name}: ${result}`);
		}
		// how far it is: the stage under way in the version's boxes, once done what stands at the right of its head; the
		// original's replays go beside the version's own and may end after them
		const standing =
			[...root.querySelectorAll(".stage-steps > .now > b")].at(-1) ??
			root.querySelector(".xp-standing");
		const said = standing?.textContent ?? "";
		if (said && said !== "original replays") add(watched.said, said);
		const cell = root.querySelector('[data-pair="p1"] .ab');
		if (cell)
			add(
				watched.cell,
				cell.classList.contains("to-come") ? cell.className : "answer",
			);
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
async function shopServed(
	isMixed: boolean,
	{
		withLabels = false,
		withMore = false,
		withRubric = false,
		pace = PACE_MS,
	} = {},
) {
	const port = await freePort();
	const server: ChildProcess = spawn(
		"bun",
		[
			fixture,
			String(port),
			String(pace),
			...(isMixed ? ["mixed"] : []),
			...(withLabels ? ["labels"] : []),
			...(withMore ? ["more"] : []),
			...(withRubric ? ["rubric"] : []),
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

/** The page as it stands, kept where pictures are asked for. */
const pictured = async (page: Page, name: string) => {
	if (process.env.GBENCH_PICTURES)
		await page.screenshot({
			path: join(process.env.GBENCH_PICTURES, `${name}.png`),
		});
};

/** On a version once it has started, whether the page went to it by itself (runs-cases-waves#D40) or came after it. */
const versionOpened = async (page: Page, address: string, name: string) => {
	await expect(page.getByTestId(`version-${name}`)).toBeAttached({
		timeout: 30_000,
	});
	await page.goto(`${address}#exp:1/${name}`);
};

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
			await expect(page.getByTestId("experiment-page")).toBeVisible();
			shop.go();
			await versionOpened(page, shop.address, "v1");
			const panel = page.getByTestId("panel-version");
			// before any replay is in, every case and every pair is there
			await expect(panel.locator("[data-pair]")).toHaveCount(18);
			await page.waitForTimeout(400);
			// how far it is, in its box at the version's head and in its row of the list, where that is in sight
			await expect(panel.locator(".stage-steps > .now > .count")).toContainText(
				["0 of 18 replays", "0 of 18 replays"],
			);
			await expect(
				page.getByTestId("version-v1").locator(".cases-tried:visible"),
			).toHaveText(width > 900 ? ["0 of 12 replayed"] : []);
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
				await expect(
					pane === "case"
						? beside
								.getByTestId("panel-case")
								.locator('[data-criterion="clear-to-trade-recruiter"]')
								.first()
						: beside.getByTestId("version-v1"),
				).toBeAttached();
				await beside.waitForTimeout(600);
				await beside.evaluate(watch, `[data-pane="${pane}"]`);
			}
			shop.go();
			await shop.isDone();
			await expect(panel.locator(".xp-standing")).toContainText("judged");
			await page.waitForTimeout(700);
			const watched = await watchedIn(page);
			expectStill(watched);
			if (isBeside) expectStill(await watchedIn(beside));
			expect(watched.unfounded).toEqual([]);
			// each state in its turn, never one twice
			const states = watched.said.map(
				(each) => /^judged\b/.exec(each)?.[0] ?? each,
			);
			expect(states.filter((each, at) => each !== states[at - 1])).toEqual([
				"v1 replays",
				"judging",
				"judged",
			]);
			// some of its criteria answered lasts less than the page's 250 ms between two reads: seen or not, never out of turn
			const inTurn = ["ab out to-come", "ab to-come", "answer"];
			expect(watched.cell).toEqual(
				inTurn.filter(
					(each) => each !== "ab to-come" || watched.cell.includes(each),
				),
			);
			expect(await panel.evaluate((each) => each.scrollTop)).toBe(scrolled);
			await expect(order.locator("option:checked")).toHaveText(
				width === 820 ? "name" : "list",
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
				// opened again, its cases stand as the list has them, whatever they came to; by a criterion when it is picked
				const names = () =>
					panel
						.locator("[data-case]")
						.evaluateAll((all) =>
							all.map((each) => (each as HTMLElement).dataset.case),
						);
				const listed = await names();
				await page.getByRole("button", { name: "close the version" }).click();
				await page.getByTestId("version-v1").click();
				await expect(order.locator("option:checked")).toHaveText("list");
				expect(await names()).toEqual(listed);
				await order.selectOption({ label: "clear-to-trade-recruiter" });
				await expect.poll(names).not.toEqual(listed);
				expect((await names()).toSorted()).toEqual(listed.toSorted());
				await order.selectOption({ label: "list" });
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
	test(`nothing moves in the list of versions, from its first version to the result, at ${viewport.width} wide`, async ({
		page,
	}) => {
		test.setTimeout(120_000);
		await page.setViewportSize(viewport);
		const shop = await shopServed(false);
		try {
			const versions = page;
			await versions.goto(`${shop.address}#exp:1`);
			await expect(versions.getByTestId("experiment-page")).toBeVisible();
			await versions.waitForTimeout(600);
			// at rest it does not say that it runs
			await expect(versions.locator(".xp")).not.toContainText("running");
			shop.go();
			// the first version brings the list: from here on every row stays
			await expect(versions.getByTestId("version-v1")).toBeVisible({
				timeout: 20_000,
			});
			await versions.evaluate(watch, '[data-pane="versions"]');
			shop.go();
			await shop.isDone();
			await expect(versions.getByTestId("version-v1")).toContainText("▲");
			await versions.waitForTimeout(700);
			const rows = await watchedIn(versions);
			expectStill(rows);
		} finally {
			shop.stop();
		}
	});

test("a version's panel at its narrowest: its cases and its results go sideways in their own box, to the last column, nothing clipped", async ({
	page,
}) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1536, height: 730 });
	const shop = await shopServed(true, { pace: UNWATCHED_MS });
	try {
		await page.goto(`${shop.address}#exp:1`);
		shop.go();
		shop.go();
		await shop.isDone();
		await versionOpened(page, shop.address, "v1");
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
	test(`the cases' one band stays at the panel's top over its columns, pair open or not, light and dark, at ${width} wide, however narrow`, async ({
		page,
	}) => {
		test.setTimeout(120_000);
		await page.setViewportSize({ width, height });
		const shop = await shopServed(true, { pace: UNWATCHED_MS });
		try {
			await page.goto(`${shop.address}#exp:1`);
			shop.go();
			shop.go();
			await shop.isDone();
			await versionOpened(page, shop.address, "v1");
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
						head: each.querySelector<HTMLElement>(".xp-case-head")
							?.offsetHeight,
					};
				});
			for (const colorScheme of ["light", "dark"] as const) {
				await page.emulateMedia({ colorScheme });
				await page.waitForTimeout(200);
				// by their names, broken where they join two words
				expect(await bandRead()).toMatchObject({
					isAtTop: true,
					isAligned: true,
					head: 24,
				});
				await panel.locator("[data-pair]").nth(1).click();
				await expect(page.getByTestId("panel-case")).toBeVisible();
				await page.waitForTimeout(300);
				expect(await bandRead()).toMatchObject({
					isAtTop: true,
					isAligned: true,
				});
				await page.getByRole("button", { name: "close the case" }).click();
				await page.waitForTimeout(300);
			}
			// dragged as narrow as it goes: still their names, over their cells
			const grip = page.locator(".xp-grip").first();
			await grip.focus();
			for (let at = 0; at < 40; at++) await page.keyboard.press("ArrowRight");
			await page.waitForTimeout(300);
			// at 1536 the cases go on past the panel's foot: the band is held at its top, not merely in its place
			expect(await bandRead()).toMatchObject({
				isAtTop: true,
				isAligned: true,
				...(width === 1536 ? { isPast: true } : {}),
			});
		} finally {
			shop.stop();
		}
	});

test("the first Tab skips the menu; Esc back up to the experiments puts the keyboard on the one left", async ({
	page,
}) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1920, height: 950 });
	const shop = await shopServed(false, { pace: UNWATCHED_MS });
	try {
		await page.goto(`${shop.address}#exp:1`);
		// V2-9: straight to the content, past the menu and its graphs
		await expect(page.getByTestId("skip-to-content")).toBeAttached();
		await page.keyboard.press("Tab");
		await expect(page.getByTestId("skip-to-content")).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(page.locator("main.main")).toBeFocused();
		shop.go();
		shop.go();
		await shop.isDone();
		await versionOpened(page, shop.address, "v1");
		// V2-7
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
		const shop = await shopServed(false, {
			withLabels: true,
			pace: UNWATCHED_MS,
		});
		try {
			await page.goto(`${shop.address}#exp:1`);
			shop.go();
			shop.go();
			await shop.isDone();
			shop.go();
			await shop.until("second");
			await versionOpened(page, shop.address, "v2");
			const panel = page.getByTestId("panel-version");
			const standing = panel.locator(".xp-standing");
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
						// W-16: the table directly under the stages, no room kept for a summary
						gap:
							topOf('[data-component="CriterionGrid"]') -
							bottomOf('[data-component="StageSteps"]'),
						// W-17: the pane as wide inside whether it scrolls or not
						inside: [frame.left, root.clientWidth].map((n) => n.toFixed(1)),
						// W-18: every link of the head drawn alike, away from focus and hover
						links: [...root.querySelectorAll(".xp-sub .xp-link")].map(
							(link) =>
								`${getComputedStyle(link).textDecorationLine} ${getComputedStyle(link).color}`,
						),
						standing: root.querySelector(".xp-standing")?.textContent ?? "",
						// D2-1: the pairs to label, offered once a version is judged
						toLabel:
							[...root.querySelectorAll(".xp-sub .xp-link")]
								.map((link) => link.textContent ?? "")
								.find((words) => words.endsWith("to label")) ?? "",
					};
				});
			};
			const judging = await read();
			// D2-1: the pairs to label offered now on the version judged; F6: on one with nothing judged none, their place held
			shop.go();
			await shop.until("labelled");
			await panel.getByRole("button", { name: "previous version" }).click();
			await expect(standing).toContainText(/^judged \S/);
			await expect(panel.getByText(/^\d+ pairs? to label$/)).toBeVisible();
			const judged = await read();
			await panel.getByRole("button", { name: "next version" }).click();
			await expect(standing).toContainText(/^started \S/);
			const labelled = await read();
			expect(judging.toLabel).toBe("");
			expect(labelled.toLabel).toBe("");
			expect(labelled.rows).toEqual(judging.rows);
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
		const shop = await shopServed(true, { pace: UNWATCHED_MS });
		try {
			await page.goto(`${shop.address}#exp:1`);
			shop.go();
			shop.go();
			await shop.isDone();
			await versionOpened(page, shop.address, "v1");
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
						inList: textOf('[data-testid="version-v1"]'),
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
				// its word, a mark a criterion, on how many of the cases, then what it changed (runs-cases-waves#D37)
				expect(seen.inList).toMatch(
					/^v1\W*(better than|worse than|mixed against|can't tell from) original\d+ of \d+it says/,
				);
				expect(seen.resultsOver).toBeLessThanOrEqual(1);
				expect(seen.cut).toEqual([]);
				expect(seen.results).toContain("Confidence interval");
				// how many there are; how many of them it ran on, each version says beside its squares (runs-cases-waves#D39)
				expect(seen.cases[0]).toMatch(/version\d+ cases/);
				expect(seen.cases[1]).toMatch(/\d+ judged · \d+ not tried by v1/);
				expect(seen.results).not.toContain("To improve");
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

test("judged again on a changed rubric: the version left open goes on to the criteria being asked, as they are answered, the earlier results one press away; the list has it among those of the new rubric from the start", async ({
	page,
}) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1536, height: 730 });
	const shop = await shopServed(true, { withRubric: true, pace: 40 });
	const panel = page.getByTestId("panel-version");
	const criteria = () =>
		panel
			.locator('[data-component="CriterionGrid"] [data-criterion]')
			.evaluateAll((all) =>
				all.map((each) => each.getAttribute("data-criterion")),
			);
	const EARLIER = "claims-shown-not-asserted";
	const NOW = ["first-look-convinces", "ready-to-send"];
	try {
		await page.goto(`${shop.address}#exp:1`);
		shop.go();
		shop.go();
		await shop.isDone();
		await versionOpened(page, shop.address, "v1");
		await expect.poll(criteria).toContain(EARLIER);
		shop.go();
		await expect(page.getByTestId("now-line")).toContainText(
			/Judging v1 on the new rubric: \d+ of 18 replays/,
		);
		await expect.poll(criteria).toEqual(expect.arrayContaining(NOW));
		expect(await criteria()).not.toContain(EARLIER);
		await expect(panel).not.toContainText("earlier rubric");
		const list = page.locator('[data-component="VersionList"]');
		await expect(list).toContainText("v1");
		await expect(list).not.toContainText("earlier rubric");
		for (const colorScheme of ["light", "dark"] as const) {
			await page.emulateMedia({ colorScheme });
			await pictured(page, `rubric-${colorScheme}`);
		}
		// the earlier results, opened on purpose, stay
		await expect(panel.locator(".xp-seg button")).toHaveText(["original"]);
		await panel.getByTestId("comparisons-run").click();
		const lines = page.getByTestId(/^comparison-\d+$/);
		await expect(lines).toHaveCount(2);
		await pictured(page, "rubric-comparisons");
		await lines.filter({ hasText: "earlier rubric" }).click();
		await expect.poll(criteria).toContain(EARLIER);
		await expect(panel).toContainText("earlier rubric");
		await pictured(page, "rubric-earlier");
		await shop.until("rubric done");
		expect(await criteria()).toContain(EARLIER);
		await panel.getByTestId("comparisons-run").click();
		await lines.filter({ hasNotText: "earlier rubric" }).click();
		await expect.poll(criteria).toEqual(expect.arrayContaining(NOW));
		await expect(list).not.toContainText("earlier rubric");
	} finally {
		shop.stop();
	}
});

test("a second line on a version: its cases are marked where they stand; no case moves, before it, while it runs or after", async ({
	page,
}) => {
	test.setTimeout(120_000);
	await page.setViewportSize({ width: 1536, height: 730 });
	const shop = await shopServed(false, { withMore: true });
	const inBoth = async (name: string) => {
		for (const colorScheme of ["dark", "light"] as const) {
			await page.emulateMedia({ colorScheme });
			await pictured(page, `${name}-${colorScheme}`);
		}
	};
	try {
		await page.goto(`${shop.address}#exp:1`);
		shop.go();
		shop.go();
		await shop.isDone();
		await versionOpened(page, shop.address, "v1");
		const panel = page.getByTestId("panel-version");
		await expect(panel.locator("[data-pair]")).toHaveCount(18);
		const rest = panel.locator(".untried");
		await expect(rest).toHaveCount(6);
		const inOrder = () =>
			panel
				.locator("[data-case]")
				.evaluateAll((all) =>
					all.map((each) => (each as HTMLElement).dataset.case),
				);
		const order = await inOrder();
		expect(order).toHaveLength(12);
		const offer = panel.locator('[data-component="MoreCases"]');
		await expect(offer).toContainText("Run v1 on the other 6 cases");
		// read, not pressed
		await expect(rest.locator("button")).toHaveCount(0);
		const nowLine = page.getByTestId("now-line");
		await expect(nowLine).toContainText("6 of 12 cases");
		// a pair of the first wave open on a page of its own, all through the second (D43)
		const reading = await page.context().newPage();
		await reading.setViewportSize({ width: 1536, height: 730 });
		await reading.goto(`${shop.address}#exp:1`);
		await reading.getByTestId("version-v1").click();
		await reading.locator('[data-pair="p1"]').click();
		await expect(reading).toHaveURL(/compare:\d+\/p1$/);
		const its = reading.getByTestId("panel-version");
		/** The table, the squares and the rows, all on as many cases. */
		const addsUpTo = async (judged: number) => {
			await expect(
				its.locator('[data-component="CriterionGrid"] .dg-head'),
			).toContainText(`on ${judged} of 12 cases`);
			await expect(
				its.locator('[data-component="CaseCover"] .done'),
			).toHaveCount(judged);
			await expect(reading.getByTestId("panel-case")).toContainText("replay 1");
			await expect(its.locator('[data-pair="p1"]')).toHaveAttribute(
				"aria-pressed",
				"true",
			);
		};
		await addsUpTo(6);
		await rest.last().scrollIntoViewIfNeeded();
		await inBoth("cases-not-tried");
		await panel.evaluate((each) => {
			each.scrollTop = 0;
		});
		shop.go();
		const inRound = panel.locator(".xp-case.in-round");
		await expect(inRound).toHaveCount(4);
		await expect(rest).toHaveCount(2);
		await expect(offer).toHaveCount(0);
		await expect(nowLine).toContainText("on four more cases");
		await expect(
			page
				.getByTestId("version-v1")
				.locator("xpath=ancestor-or-self::*[@data-line][1]"),
		).toContainText(/\d+ (replayed|judged)/);
		await page.waitForTimeout(300);
		expect(await inOrder()).toEqual(order);
		await page.evaluate(watch, '[data-pane="version"]');
		await inRound.first().scrollIntoViewIfNeeded();
		await inBoth("cases-in-this-wave");
		await expect(nowLine).toContainText("Judging");
		const { places } = await watchedIn(page);
		expect(await inOrder()).toEqual(order);
		const cases = Object.entries(places).filter(([key]) =>
			/^(case|pair p\d+$)/.test(key),
		);
		expect(cases.length).toBeGreaterThan(40);
		expect(cases.filter(([, at]) => at.length > 1)).toEqual([]);
		await shop.until("more done");
		await expect(inRound).toHaveCount(0);
		await expect(nowLine).toContainText("10 of 12 cases");
		await expect(rest).toHaveCount(2);
		await expect(offer).toHaveCount(1);
		expect(await inOrder()).toEqual(order);
		await expect(reading).toHaveURL(/compare:\d+\/p1$/);
		await addsUpTo(10);
		// the first wave's address, opened cold
		await reading.reload();
		await addsUpTo(10);
	} finally {
		shop.stop();
	}
});

for (const [width, height] of [
	[1920, 950],
	[1536, 730],
] as const)
	for (const count of [7, 10])
		test(`F47: ${count} criteria at ${width} wide: a number over each column and a sign in each cell, sideways only at 10 beside a pair on a small screen; the case's name and its difference held`, async ({
			page,
		}) => {
			test.setTimeout(120_000);
			await page.setViewportSize({ width, height });
			const shop = await shopServed(true, { pace: UNWATCHED_MS });
			try {
				// the shop's four over again under long names, as a real project's
				const manyOf = <Each extends { reading: string }>(all: Each[]) =>
					Array.from({ length: count }, (_, at) => {
						const each = all[at % all.length] as Each;
						return at < all.length
							? each
							: { ...each, reading: `answers-what-was-asked-of-it-${at}` };
					});
				await page.route("**/api/comparisons/*", async (route) => {
					const answer = await route.fetch();
					const detail = await answer.json();
					for (const pair of detail.pairs)
						if (pair.readings.length) pair.readings = manyOf(pair.readings);
					detail.comparison.verdicts = manyOf(detail.comparison.verdicts);
					await route.fulfill({ response: answer, json: detail });
				});
				await page.goto(`${shop.address}#exp:1`);
				shop.go();
				shop.go();
				await shop.isDone();
				await versionOpened(page, shop.address, "v1");
				const panel = page.getByTestId("panel-version");
				await expect(panel.locator("[data-pair]")).toHaveCount(18);
				await panel.locator(".cases-h").evaluate((head) => {
					head.scrollIntoView({ block: "start" });
				});
				const read = () =>
					panel.evaluate(async (each) => {
						const list = each.querySelector(".plist") as HTMLElement;
						const band = each.querySelector(
							'[data-component="CasesBand"]',
						) as HTMLElement;
						const row = each.querySelector("[data-pair]") as HTMLElement;
						const cells = [...row.querySelectorAll<HTMLElement>(".ab")];
						const names = [
							...band.querySelectorAll<HTMLElement>("[data-criterion]"),
						];
						list.scrollLeft = list.scrollWidth;
						await new Promise((done) => setTimeout(done, 200));
						const box = list.getBoundingClientRect();
						const last = cells.at(-1)?.getBoundingClientRect();
						const seen = {
							cells: cells.length,
							numbers: names.map((name) => name.textContent ?? ""),
							inWords: [...each.querySelectorAll(".prow > .ab")]
								.map((cell) => cell.textContent ?? "")
								.filter((words) => /better|worse|same|yes|no/.test(words)),
							isSideways: list.scrollWidth > list.clientWidth + 1,
							// the difference stands clear of the heading, never under it
							isDeltaClear: [...each.querySelectorAll(".xp-case-head")].every(
								(head) => {
									const told = head.querySelector(".pid");
									const delta = head.querySelector(".delta > *");
									return (
										!told ||
										!delta ||
										told.getBoundingClientRect().right <=
											delta.getBoundingClientRect().left
									);
								},
							),
							cut: [...cells, ...names].filter(
								(one) =>
									one.scrollWidth > one.clientWidth + 1 && one.clientWidth,
							).length,
							// each name over its own cells, scrolled to the end too
							isAligned: cells.every((cell, at) => {
								const head = names[at]?.closest(".xp-band-grid > span");
								return (
									head &&
									Math.abs(
										head.getBoundingClientRect().left -
											cell.getBoundingClientRect().left,
									) < 1
								);
							}),
							isLastInSight: (last?.right ?? 9e9) <= box.right + 1,
							isNameHeld: [
								".xp-case-head .pid",
								".case-told",
								".prow .pid",
							].every((held) => {
								const left = list
									.querySelector(held)
									?.getBoundingClientRect().left;
								return left === undefined || Math.abs(left - box.left) < 1;
							}),
							panelOver: each.scrollWidth - each.clientWidth,
							pageOver:
								document.documentElement.scrollWidth -
								document.documentElement.clientWidth,
						};
						list.scrollLeft = 0;
						return seen;
					});
				const isRight = {
					cells: count,
					numbers: Array.from({ length: count }, (_, at) => `${at + 1}`),
					inWords: [],
					isSideways: false,
					isDeltaClear: true,
					cut: 0,
					isAligned: true,
					isLastInSight: true,
					isNameHeld: true,
					panelOver: 0,
					pageOver: 0,
				};
				for (const colorScheme of ["light", "dark"] as const) {
					await page.emulateMedia({ colorScheme });
					await page.waitForTimeout(200);
					expect(await read()).toEqual(isRight);
					await pictured(page, `f47-${count}-${width}-${colorScheme}`);
					await panel.locator("[data-pair]").nth(1).click();
					await expect(page.getByTestId("panel-case")).toBeVisible();
					await page.waitForTimeout(300);
					expect(await read()).toEqual({
						...isRight,
						isSideways: count === 10 && width === 1536,
					});
					await pictured(page, `f47-${count}-${width}-pair-${colorScheme}`);
					await page.getByRole("button", { name: "close the case" }).click();
					await page.waitForTimeout(300);
				}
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
		const list = page.locator('[data-component="ExperimentHead"]');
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
	const shop = await shopServed(false, { pace: UNWATCHED_MS });
	try {
		shop.go();
		shop.go();
		await shop.isDone();
		// come to once v1 is there: open before, the page goes to it by itself (runs-cases-waves#D40)
		await page.goto(`${shop.address}#exp:1`);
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
