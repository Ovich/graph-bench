import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type {
	CallRow,
	InstanceState,
	RunDetail,
	StoreView,
} from "@graph-bench/contracts";
import { expect, type Page, test } from "@playwright/test";
import { rangeAnswer, rangeRun } from "../src/runs/range.fixture";
import {
	MANY_READS,
	PAIR_ORIGINAL,
	PAIR_VERSION,
	RUN_STORE,
	RUN_TASK_STEPS,
} from "../src/store/store.fixture";

// The Store tool and the pair page's store (store-capture §5), at the two sizes that decide, light and dark, with the
// scrollbars a person sees: the instance's read API answers are stood in for with the made-up stores, as the instance
// does not serve a run's store yet; the pair's from the slow shop, its pairs given the two stores.
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");
const shopFixture = resolve(
	import.meta.dirname,
	"../../gbench/src/instance/slow-try.fixture.ts",
);
const GRAPH = "memory_js";
const SIZES = [
	{ width: 1920, height: 950 },
	{ width: 1536, height: 730 },
] as const;
/** The pair page's store: its own sideways checks are of it. */
const PAIR_STORE = '[data-testid="pair-store"]';
const THEMES = ["light", "dark"] as const;

// scrollbars drawn, as a person sees them: Chromium headless hides them, and the room they take
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

const runOf = (name: string): RunDetail => ({
	graphId: GRAPH,
	name,
	address: `${GRAPH}/${name}`,
	threadId: `thread-${name}`,
	runId: `run-${name}`,
	status: "success",
	startedBy: "graph-bench",
	byBench: true,
	startedAt: "2026-12-22T09:41:00.000Z",
	endedAt: "2026-12-22T09:41:09.000Z",
	calls: 1,
	tools: 0,
	callsFrom: "stream",
	readFromState: null,
	cost: 0.01,
	readShare: null,
	tasks: RUN_TASK_STEPS.map((step) => ({
		namespace: "",
		node: ["__start__", "load_profile", "enrich", "rank", "cleanup", "reply"][
			step
		] as string,
		taskId: `task-${step}`,
		step,
		startedAt: "2026-12-22T09:41:01.000Z",
		endedAt: "2026-12-22T09:41:02.000Z",
	})),
	checkpoints: [],
	worktree: "",
	commit: "",
});

const callOf = (run: string): CallRow =>
	({
		seq: 1,
		kind: "model",
		n: 1,
		number: "0001",
		address: `${GRAPH}/${run}/0001`,
		node: "enrich",
		path: ["enrich"],
		step: 2,
		taskId: "task-2",
		model: "claude-stub",
		state: "ended",
		source: "live",
		sentAt: "2026-12-22T09:41:01.500Z",
		tookMs: 100,
		inputTokens: 10,
		outputTokens: 5,
		tags: [],
		cost: 0.01,
	}) as CallRow;

/** What the bench says of either store: alike but for how many items are read. */
const totalsOf = (reads: number) => ({
	ops: { get: reads, search: 1, put: 2, delete: 1 },
	misses: 1,
	searchedOutside: 0,
	kinds: {
		added: 1,
		edited: 1,
		removed: 1,
		written: 0,
		read: reads,
		missed: 1,
	},
});

const ONE_CALL = {
	steps: [{ graphId: GRAPH, path: ["enrich"], calls: 1 }],
	tools: 0,
	failedCalls: 0,
	cut: { calls: 0, reasons: [] },
	live: 0,
	longest: null,
	models: ["claude-stub"],
	customEvents: 0,
};

/** How long the stores are held back: the frame before them is checked. */
const held = { ms: 0 };
/** The one run the range holds. */
const shown = { run: "replayed" };

/** The read API of one graph with two runs: `replayed` on a case's seed, `captured` from a served run, many reads. */
async function standInForTheReadApi(page: Page) {
	const stores: Record<string, StoreView> = {
		replayed: RUN_STORE,
		captured: MANY_READS,
	};
	const runs = Object.keys(stores).map(runOf);
	await page.route("**/api/live", (route) =>
		route.fulfill({
			contentType: "text/event-stream",
			body: 'retry: 600000\ndata: {"seq":1}\n\n',
		}),
	);
	await page.route("**/api/activity*", (route) => route.fulfill({ json: [] }));
	await page.route("**/api/experiments-listed", (route) =>
		route.fulfill({ json: { experiments: [] } }),
	);
	await page.route("**/api/state", async (route) => {
		const real = (await (await route.fetch()).json()) as InstanceState;
		await route.fulfill({
			json: {
				...real,
				recording: { ...real.recording, on: true },
				servers: [
					{
						url: "http://127.0.0.1:9",
						language: "js",
						up: true,
						state: "up",
						graphs: [
							{
								graph_id: GRAPH,
								assistant_id: GRAPH,
								name: GRAPH,
								state: "up",
								runCount: runs.length,
							},
						],
					},
				],
			} satisfies InstanceState,
		});
	});
	await page.route("**/api/range/**", async (route) => {
		const isStore = route.request().url().includes("/range/store");
		if (isStore) await new Promise((done) => setTimeout(done, held.ms));
		const answer = rangeAnswer(
			runs
				.filter(({ name }) => name === shown.run)
				.map((run, n) =>
					rangeRun(n, {
						graphId: run.graphId,
						name: run.name,
						startedAt: run.startedAt,
						endedAt: run.endedAt,
					}),
				),
			(run) => (isStore ? [stores[run.name]] : [callOf(run.name)]) as CallRow[],
		);
		const reads = shown.run === "captured" ? 122 : 2;
		await route.fulfill({
			json: {
				...answer,
				totals: { ...answer.totals, ...(isStore ? totalsOf(reads) : ONE_CALL) },
			},
		});
	});
	for (const run of runs) {
		await page.route(`**/api/runs/${GRAPH}/${run.name}`, (route) =>
			route.fulfill({ json: run }),
		);
		await page.route(`**/api/runs/${GRAPH}/${run.name}/calls`, (route) =>
			route.fulfill({ json: [callOf(run.name)] }),
		);
		await page.route(`**/api/runs/${GRAPH}/${run.name}/store`, (route) =>
			route.fulfill({ json: stores[run.name] }),
		);
	}
	await page.route("**/api/graphs/*/structure*", (route) =>
		route.fulfill({ status: 404, body: "no structure here" }),
	);
}

/** Each mark in its colour: `+` ok, `−` err, `~` ink; the warning colour only for a miss. */
const marksIn = (page: Page, within: string) =>
	page.evaluate((within) => {
		const colour = (name: string) => {
			const probe = document.createElement("i");
			probe.style.color = `var(${name})`;
			document.body.append(probe);
			const said = getComputedStyle(probe).color;
			probe.remove();
			return said;
		};
		const of = (selector: string) => {
			const found = document.querySelector(`${within} ${selector}`);
			return found ? getComputedStyle(found).color : "none";
		};
		return {
			add: of(".store-mark.add") === colour("--ok"),
			del: of(".store-mark.del") === colour("--err"),
			edit: of(".store-mark.edit") === colour("--ink"),
		};
	}, within);

/** Nothing scrolls sideways: not the page, not a list, not a panel; the scrollbars take their room. Within a part, the
 * page and that part only: another grid's own sideways box is its own spec's (the results table's, nothing-moves'). */
const sideways = (page: Page, within?: string) =>
	page.evaluate(
		(part) =>
			[
				document.scrollingElement,
				...document.querySelectorAll(
					part
						? `${part}, ${part} .dg`
						: ".dt-pane, .split-side, .xp-panel, .pst, .dg",
				),
			]
				.filter((each): each is Element => each !== null)
				.filter((each) => each.scrollWidth > each.clientWidth + 1)
				.map(
					(each) =>
						`${each.className || each.tagName}: ${each.scrollWidth} > ${each.clientWidth}`,
				),
		within,
	);

async function bench(scratch: string) {
	// a project folder of its own: the home itself is no project (T15)
	const project = join(scratch, "project");
	mkdirSync(project);
	const environment = {
		...process.env,
		HOME: scratch,
		USERPROFILE: scratch,
		GBENCH_NO_HUB: "1",
		GBENCH_NO_DISCOVER: "1",
	};
	const gbench = (...args: string[]) =>
		spawnSync("bun", [entry, ...args], {
			cwd: project,
			windowsHide: true,
			env: environment,
			encoding: "utf8",
			timeout: 45_000,
		});
	const opened = JSON.parse(gbench("--json").stdout) as {
		data: { url: string };
	};
	return { url: opened.data.url, stop: () => gbench("--stop") };
}

test("the Store tool: key 7 opens it, facts, rows, the reads folded, nothing open until a row is pressed", async ({
	page,
}, info) => {
	test.setTimeout(150_000);
	const instance = await bench(
		mkdtempSync(join(tmpdir(), "gbench-e2e-store-")),
	);
	const addressOf = (run: string, view: string) =>
		`${instance.url}#${GRAPH}/${run}?tool=${view}`;
	try {
		await standInForTheReadApi(page);
		// L-8: the tabs are the run's from first paint, Store's among them, while its store is still read; none moves once read
		held.ms = 1_500;
		await page.setViewportSize(SIZES[1]);
		const storeRead = page.waitForResponse("**/range/store*", {
			timeout: 10_000,
		});
		await page.goto(addressOf("replayed", "store"));
		const tabs = page.locator('[data-component="tool-tabs"] [role="tab"]');
		await expect(tabs).toHaveCount(7);
		const placesOf = () =>
			tabs.evaluateAll((all) =>
				all.map((each) => JSON.stringify(each.getBoundingClientRect())),
			);
		const before = await placesOf();
		await storeRead;
		await page.waitForTimeout(300);
		await expect(tabs).toHaveCount(7);
		expect(await placesOf()).toEqual(before);
		held.ms = 0;
		for (const viewport of SIZES)
			for (const colorScheme of THEMES) {
				const at = `${viewport.width} ${colorScheme}`;
				await page.setViewportSize(viewport);
				await page.emulateMedia({ colorScheme });
				await page.goto("about:blank");
				await page.goto(addressOf("replayed", "calls"));
				await expect(page.getByTestId("call-row").first()).toBeVisible();
				// the run has store calls: its tab, the seventh, after the six
				await expect(tabs).toHaveCount(7);
				await expect(tabs.nth(6)).toHaveAttribute(
					"data-testid",
					"tool-tab-store",
				);
				await page.locator("body").click({ position: { x: 5, y: 5 } });
				await page.keyboard.press("7");
				const tool = page.getByTestId("store-tool");
				await expect(tool).toBeVisible();
				const facts = page.locator('[data-component="store-facts"]');
				await expect(facts).toContainText("3 changes: ");
				await expect(facts).toContainText("6 operations");
				await expect(facts).toContainText("1 miss");
				await expect(facts).toContainText("seeded from c-0412");
				// in order: one row per operation; nothing opens unasked
				await expect(page.getByTestId("store-row")).toHaveCount(6);
				await expect(
					page.locator('[data-component="store-ops"]'),
				).toContainText("search documents › u-7f3a");
				await expect(
					page.locator('[data-component="store-ops"]'),
				).toContainText("→ 2,000 items");
				await expect(page.getByTestId("inspector")).toHaveCount(0);
				expect(await sideways(page), `${at}, in order`).toEqual([]);
				await page.screenshot({
					path: info.outputPath(
						`store-${viewport.width}-${colorScheme}-order.png`,
					),
				});
				// an operation pressed: its item as the run left it, the calls its node made then
				await page.locator('[data-kind="edited"]').click();
				const item = page.getByTestId("store-item");
				await expect(item).toContainText("Changed by this run");
				await expect(item).toContainText("Value at the end");
				await expect(item.getByTestId("store-op")).toHaveCount(2);
				await expect(item.getByTestId("call-numbers")).toContainText("0001");
				await page.keyboard.press("Escape");
				await expect(page.getByTestId("inspector")).toHaveCount(0);

				await page
					.getByTestId("list-order")
					.getByRole("button", { name: "by item" })
					.click();
				await expect(page.getByTestId("store-row")).toHaveCount(4);
				await expect(page.getByTestId("store-reads")).toHaveAttribute(
					"aria-expanded",
					"false",
				);
				// the warning colour only for the miss
				const miss = page.locator('[data-kind="missed"] .remark.warn');
				await expect(miss).toHaveText("miss");
				expect(await marksIn(page, '[data-testid="store-items"]'), at).toEqual({
					add: true,
					del: true,
					edit: true,
				});
				expect(await sideways(page), at).toEqual([]);
				await page.screenshot({
					path: info.outputPath(`store-${viewport.width}-${colorScheme}.png`),
				});

				// a row pressed opens it: what was changed, its value at the end, its operations under their run
				await page.locator('[data-kind="edited"]').click();
				await expect(item).toContainText("Changed by this run");
				await expect(item.getByTestId("store-write")).toHaveCount(1);
				await expect(item.getByTestId("store-open-run")).toHaveText(
					`${GRAPH}/replayed`,
				);
				await expect(page.locator(".insp-title")).toContainText(
					"profile_writes › u-7f3a › bio",
				);
				expect(await sideways(page), `${at}, opened`).toEqual([]);
				await page.screenshot({
					path: info.outputPath(
						`store-${viewport.width}-${colorScheme}-open.png`,
					),
				});
				await page.keyboard.press("Escape");
				await expect(page.getByTestId("inspector")).toHaveCount(0);
			}

		// a captured run: when its seed was taken; its reads one fold, fifty at a time; scrolled, never sideways
		await page.setViewportSize(SIZES[1]);
		shown.run = "captured";
		await page.goto(addressOf("captured", "store"));
		await page.reload();
		await expect(page.locator('[data-component="store-facts"]')).toContainText(
			"seed taken",
		);
		await page.getByRole("button", { name: "by item" }).click();
		const reads = page.getByTestId("store-reads");
		await expect(reads).toContainText("121 read in documents › u-7f3a");
		await reads.click();
		await expect(page.getByTestId("store-row")).toHaveCount(4 + 50);
		await page.getByTestId("store-reads-more").click();
		await expect(page.getByTestId("store-row")).toHaveCount(4 + 100);
		const list = page.getByTestId("store-items");
		expect(
			await list.evaluate((each) => each.scrollHeight > each.clientHeight),
		).toBe(true);
		expect(await sideways(page)).toEqual([]);
		await page.screenshot({ path: info.outputPath("store-1536-reads.png") });
		// a kind chip narrows the list to that kind
		await page.getByTestId("kind-chip-added").click();
		await expect(page.getByTestId("store-row")).toHaveCount(1);
	} finally {
		await page.unrouteAll({ behavior: "ignoreErrors" });
		instance.stop();
	}
});

const freePort = () =>
	new Promise<number>((done) => {
		const server = createServer().listen(0, "127.0.0.1", () => {
			const { port } = server.address() as { port: number };
			server.close(() => done(port));
		});
	});

/** The slow shop on its page, its version tried and every replay in. */
async function shopServed() {
	const port = await freePort();
	const server: ChildProcess = spawn("bun", [shopFixture, String(port), "20"], {
		windowsHide: true,
		stdio: ["pipe", "pipe", "inherit"],
		env: {
			...process.env,
			GBENCH_HOME: mkdtempSync(join(tmpdir(), "gbench-store-shop-")),
			GBENCH_NO_HUB: "1",
			GBENCH_NO_DISCOVER: "1",
		},
	});
	let said = "";
	server.stdout?.on("data", (data) => {
		said += data;
	});
	const until = (word: string) =>
		expect.poll(() => said, { timeout: 90_000 }).toContain(word);
	await until("ready");
	server.stdin?.write("go\n");
	server.stdin?.write("go\n");
	await until("done");
	return {
		address: `http://localhost:${port}/`,
		stop: () => {
			if (process.platform === "win32" && server.pid)
				spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], {
					windowsHide: true,
				});
			else server.kill("SIGKILL");
		},
	};
}

test("the pair page's store: folded under the judges' words, saying how many items differ; opened, each item's JSON as a diff, the alike folded; a side not replayed is said so (T50)", async ({
	page,
}, info) => {
	test.setTimeout(240_000);
	const shop = await shopServed();
	/** The version's store in the pair's answer, or not yet. */
	let isReplayed = true;
	await page.route("**/pairs/*", async (route) => {
		const pair = await (await route.fetch()).json();
		if (pair.a) pair.a.store = PAIR_ORIGINAL;
		if (pair.b && isReplayed) pair.b.store = PAIR_VERSION;
		else if (pair.b) delete pair.b.store;
		await route.fulfill({ json: pair });
	});
	try {
		for (const viewport of SIZES)
			for (const colorScheme of THEMES) {
				const at = `${viewport.width} ${colorScheme}`;
				isReplayed = true;
				await page.setViewportSize(viewport);
				await page.emulateMedia({ colorScheme });
				// a new page each time: the pair read again
				await page.goto("about:blank");
				await page.goto(`${shop.address}#exp:1`);
				await page.getByTestId("version-v1").click();
				const versionPanel = page.getByTestId("panel-version");
				await versionPanel.locator("[data-pair]").first().click();
				const store = page.getByTestId("pair-store");
				await expect(store).toBeVisible();
				// one line until asked for, under the judges' words, in the case's own column
				const [words, section] = await Promise.all([
					page.locator('[data-component="JudgesWords"]').boundingBox(),
					store.boundingBox(),
				]);
				expect(section && words && section.y >= words.y + words.height).toBe(
					true,
				);
				expect(section?.height).toBeLessThan(40);
				await expect(store.locator(":scope > summary")).toHaveText(
					"Store2 items differ",
				);
				await store.locator(":scope > summary").click();
				await expect(store).toContainText("v1 against original");
				await expect(page.getByTestId("pair-store-row")).toHaveCount(2);
				await expect(page.getByTestId("pair-store-same")).toHaveAttribute(
					"aria-expanded",
					"false",
				);
				expect(await sideways(page, PAIR_STORE), at).toEqual([]);
				expect(
					await store
						.locator(".jv-row, .jv-d")
						.evaluateAll(
							(all) =>
								all.filter((each) => each.scrollWidth > each.clientWidth + 1)
									.length,
						),
					`${at}: a value cut`,
				).toBe(0);
				await store.scrollIntoViewIfNeeded();
				await page.screenshot({
					path: info.outputPath(`pair-${viewport.width}-${colorScheme}.png`),
				});
				await page.getByTestId("pair-store-same").click();
				await expect(page.getByTestId("pair-store-same")).toHaveAttribute(
					"aria-expanded",
					"true",
				);
				// the case is still open
				await expect(page.getByTestId("panel-case")).toBeVisible();

				// the version not replayed yet: what the original changed against the seed, no fold
				isReplayed = false;
				await page.reload();
				await expect(store.locator(":scope > summary")).toContainText(
					"4 items changed, not replayed yet",
				);
				await store.locator(":scope > summary").click();
				await expect(page.getByTestId("pair-store-row")).toHaveCount(4);
				await expect(
					page.getByTestId("pair-store").getByText(/not replayed yet/),
				).toHaveCount(1);
				await expect(page.getByTestId("pair-store-same")).toHaveCount(0);
				expect(await sideways(page, PAIR_STORE), `${at}, not replayed`).toEqual(
					[],
				);
			}
	} finally {
		await page.unrouteAll({ behavior: "ignoreErrors" });
		shop.stop();
	}
});
