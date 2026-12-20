import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";

// A version tried under the eyes of who has its panel open: from its first replay to its last answer no case, pair or
// criterion shifts by a pixel, nor any of their columns; the pair open, the filter and the scroll stay. Positions are read
// at every frame, not at a few moments chosen.
const fixture = resolve(
	import.meta.dirname,
	"../../gbench/src/instance/slow-try.fixture.ts",
);
const PACE_MS = 60;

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
	/** What was said of how far it is, in turn. */
	said: string[];
	/** Every state a cell was in, in turn. */
	cell: string[];
	/** A result shown while its answers were not all in. */
	halves: string[];
	frames: number;
}

/** In the page: where everything stands, at every frame. */
function watch() {
	const watched: Watched = {
		places: {},
		said: [],
		cell: [],
		halves: [],
		frames: 0,
	};
	const panel = document.querySelector<HTMLElement>('[data-pane="version"]');
	const add = (list: string[], each: string) => {
		if (list.at(-1) !== each) list.push(each);
	};
	const see = () => {
		if (!panel) return;
		watched.frames++;
		const frame = panel.getBoundingClientRect();
		const put = (key: string, element: Element, isColumn = false) => {
			const { left, top, width, height } = element.getBoundingClientRect();
			const places = watched.places[key] ?? [];
			watched.places[key] = places;
			// a criterion's cell is as tall as what it holds: its row says where it stands, the cell its column
			const down = isColumn ? [] : [top + panel.scrollTop - frame.top, height];
			const at = [left, width, ...down]
				.map((each) => each.toFixed(1))
				.join(" ");
			if (!places.includes(at)) places.push(at);
		};
		for (const each of panel.querySelectorAll<HTMLElement>(
			"[data-case], [data-pair], [data-line]",
		)) {
			const { case: of, pair, line } = each.dataset;
			const key = of ? `case ${of}` : pair ? `pair ${pair}` : `row ${line}`;
			put(key, each);
			// its cells, so its columns
			const cells = pair ? each.children : line ? each.children : [];
			[...cells].forEach((cell, at) => {
				put(`${key}, cell ${at}`, cell, line !== undefined);
			});
			if (!line) continue;
			const [, result, worse, same, better] = [...each.children].map(
				(cell) => cell.textContent ?? "",
			);
			const counted = [worse, same, better].map(Number);
			if (result && counted.reduce((sum, n) => sum + n, 0) < 6)
				watched.halves.push(`${line}: ${result}`);
		}
		put("scroll", panel.firstElementChild as Element);
		add(
			watched.said,
			panel.querySelector(".xp-standing")?.textContent ?? "nothing",
		);
		const cell = panel.querySelector('[data-pair="p1"] .ab');
		add(watched.cell, cell?.textContent ? "answer" : (cell?.className ?? "-"));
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

/** The slow shop on its page; `go`: its version is tried, and, told again, its replays come in. */
async function shopServed() {
	const port = await freePort();
	const server: ChildProcess = spawn(
		"bun",
		[fixture, String(port), String(PACE_MS)],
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
		stop: () => {
			if (process.platform === "win32" && server.pid)
				spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], {
					windowsHide: true,
				});
			else server.kill("SIGKILL");
		},
	};
}

for (const [width, height] of [
	[1920, 950],
	[1536, 730],
	[820, 730],
] as const)
	test(`nothing moves from the first replay to the last answer, at ${width} wide`, async ({
		page,
	}) => {
		test.setTimeout(120_000);
		await page.setViewportSize({ width, height });
		const shop = await shopServed();
		try {
			await page.goto(`${shop.address}#exp:1`);
			await expect(page.getByTestId("version-original")).toBeVisible();
			shop.go();
			await page.getByTestId("version-v2").click({ timeout: 20_000 });
			const panel = page.getByTestId("panel-version");
			await expect(panel.locator("[data-case]").first()).toBeVisible();
			// before any replay is in, every case and every pair is there
			await expect(panel.locator("[data-pair]")).toHaveCount(18);
			await page.waitForTimeout(400);
			// how far it is, beside its name and in its row of the list, where that is in sight
			await expect(
				page.locator('[data-component="Progress"]:visible'),
			).toHaveText(Array(width > 900 ? 2 : 1).fill("replaying 0 of 18"));
			// a pair opened while it is replayed, and the cases moved to
			if (width > 900) await panel.locator('[data-pair="p2"]').click();
			await page.waitForTimeout(400);
			await panel.evaluate((each) => {
				each.scrollTop = 60;
			});
			const scrolled = await panel.evaluate((each) => each.scrollTop);
			if (width === 1536)
				await panel
					.getByLabel("order the cases by")
					.selectOption({ label: "name" });
			await page.evaluate(watch);
			shop.go();
			await shop.isDone();
			await expect(panel.locator(".xp-standing")).toContainText("judged");
			await page.waitForTimeout(500);
			const { places, said, cell, halves, frames } = await watchedIn(page);
			expect(frames).toBeGreaterThan(60);
			const moved = Object.entries(places).filter(([, at]) => at.length > 1);
			expect(moved).toEqual([]);
			expect(Object.keys(places).length).toBeGreaterThan(18 * 4);
			expect(halves).toEqual([]);
			// each state in its turn, never one twice
			const states = said.map((each) => each.split(" ")[0]);
			expect(states.filter((each, at) => each !== states[at - 1])).toEqual([
				"replaying",
				"judging",
				"judged",
			]);
			expect(cell).toEqual(["ab out", "ab", "answer"]);
			expect(await panel.evaluate((each) => each.scrollTop)).toBe(scrolled);
			const order = panel.getByLabel("order the cases by");
			await expect(order.locator("option:checked")).toHaveText(
				width === 1536 ? "name" : "recorded",
			);
			if (width > 900) {
				await expect(
					panel.locator('[data-pair="p2"][aria-pressed="true"]'),
				).toBeVisible();
				await expect(page.getByTestId("panel-case")).toContainText("says-when");
			}
		} finally {
			shop.stop();
		}
	});
