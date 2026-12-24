import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { showGraph } from "./example-graph";
import { seededExperiment } from "./seeded-experiment";

// The C1 regression checklist's page steps (T135), on one instance: the stand-in, `examples/js-graph` and one bench over a
// scratch project whose records hold experiment 1 judged (seeded-experiment.ts). Each step is a test; what the page
// says is read against what the CLI says. Steps not scripted here, and why, are posted with T135: 14 (a live experiment
// with its judges), 16 (a hooked app's store capture), 19's size split and "what goes when" (backlog V2-31/32).
const root = resolve(import.meta.dirname, "../../..");
const entry = join(root, "apps/gbench/src/main.ts");
const recordsEntry = join(root, "apps/gbench/src/records");
const examples = join(root, "examples");
const STUB_PORT = Number(process.env.GB_E2E_STUB_PORT ?? 2175);
const JS_PORT = Number(process.env.GB_E2E_JS_PORT ?? 2176);
const stubUrl = `http://127.0.0.1:${STUB_PORT}`;
const jsUrl = `http://localhost:${JS_PORT}`;
const SIZES = [
	{ width: 1920, height: 950 },
	{ width: 1536, height: 730 },
] as const;

test.describe.configure({ mode: "serial" });

const processes: ChildProcess[] = [];
let scratch = "";
let environment: NodeJS.ProcessEnv = {};

/** Stops what this spec started, by its PID and its tree. */
function stopStarted() {
	for (const started of processes.splice(0)) {
		if (!started.pid) continue;
		if (process.platform === "win32")
			spawnSync("taskkill", ["/PID", String(started.pid), "/T", "/F"], {
				windowsHide: true,
			});
		else
			try {
				process.kill(-started.pid, "SIGKILL");
			} catch {}
	}
}

const gbench = (...args: string[]) => {
	const ran = spawnSync("bun", [entry, ...args], {
		cwd: scratch,
		windowsHide: true,
		env: environment,
		encoding: "utf8",
		timeout: 120_000,
	});
	return { exit: ran.status, said: ran.stdout + ran.stderr, out: ran.stdout };
};
const linkOf = () =>
	(JSON.parse(gbench("--json").out) as { data: { url: string } }).data.url;
/** The CLI's own line that starts with `start`, as bare `gbench` prints it. */
const cliLine = (start: string) =>
	gbench()
		.out.split("\n")
		.map((line) => line.trim())
		.find((line) => line.startsWith(start));
const oneSpace = (text: string) => text.replace(/\s+/g, " ").trim();

async function untilAnswers(url: string, limitMs: number) {
	const end = Date.now() + limitMs;
	while (Date.now() < end) {
		try {
			if ((await fetch(url, { signal: AbortSignal.timeout(2_000) })).ok) return;
		} catch {}
		await new Promise((done) => setTimeout(done, 1_000));
	}
	throw new Error(`${url} did not answer within ${limitMs / 1000} s`);
}

/** Opens an address with the address bar's field, until the address bar says it. */
async function goTo(page: Page, address: string) {
	await expect(async () => {
		await page.getByTestId("address-bar").click({ timeout: 2_000 });
		await page
			.getByTestId("address-input")
			.fill(`${basename(scratch)}/${address}`, { timeout: 2_000 });
		await page.keyboard.press("Enter");
		await expect(page.getByTestId("address-bar")).toContainText(address, {
			timeout: 2_000,
		});
	}).toPass({ timeout: 30_000 });
}

test.beforeAll(async () => {
	test.setTimeout(300_000);
	scratch = realpathSync(mkdtempSync(join(tmpdir(), "gbench-e2e-checklist-")));
	environment = {
		...process.env,
		HOME: scratch,
		USERPROFILE: scratch,
		GBENCH_NO_HUB: "1",
		NO_COLOR: "1",
		GBENCH_ANTHROPIC_BASE_URL: stubUrl,
		GBENCH_ANTHROPIC_API_KEY: "stub-not-a-key",
	};
	const start = (command: string, args: string[], cwd: string, env = {}) => {
		processes.push(
			spawn(command, args, {
				cwd,
				env: { ...process.env, ...env },
				windowsHide: true,
				shell: process.platform === "win32",
				detached: process.platform !== "win32",
				stdio: "ignore",
			}),
		);
	};
	start(
		"node",
		[join(examples, "anthropic-stub/anthropic-stub.mjs"), String(STUB_PORT)],
		root,
	);
	if (!existsSync(join(examples, "js-graph/node_modules")))
		spawnSync("npx", ["-y", "yarn@1.22.22", "install"], {
			cwd: join(examples, "js-graph"),
			shell: process.platform === "win32",
			timeout: 180_000,
			windowsHide: true,
		});
	start(
		"npx",
		[
			"@langchain/langgraph-cli",
			"dev",
			"--no-browser",
			"--no-reload",
			"--port",
			String(JS_PORT),
		],
		join(examples, "js-graph"),
		{
			ANTHROPIC_BASE_URL: stubUrl,
			ANTHROPIC_API_KEY: "stub-not-a-key",
			LANGSMITH_TRACING: "false",
		},
	);
	await untilAnswers(`${jsUrl}/ok`, 90_000);
	const seeded = spawnSync(
		"bun",
		[
			"-e",
			`const { Records } = await import(${JSON.stringify(recordsEntry)});
const records = Records.open(process.cwd(), { ${process.env.GBENCH_HOME ? "" : `home: ${JSON.stringify(scratch)}, `}clock: () => new Date() });
${seededExperiment}
records.close();`,
		],
		{ cwd: scratch, encoding: "utf8", timeout: 30_000, windowsHide: true },
	);
	expect(seeded.status, seeded.stderr).toBe(0);
	expect(gbench("attach", jsUrl).exit).toBe(0);
	expect(gbench("record", "on").exit).toBe(0);
	expect(gbench("budget", "1", "--ok", "the stand-in only").exit).toBe(0);
	gbench(
		"run",
		"agent_js",
		"--label",
		"ok",
		"--input",
		'{"messages":[{"role":"user","content":"count the words in graph bench"}]}',
	);
});

test.afterAll(() => {
	gbench("--stop");
	stopStarted();
});

test("12: the Record switch says the CLI's own recording line, and its POST answers 200", async ({
	page,
}) => {
	await page.setViewportSize(SIZES[0]);
	await page.goto(linkOf());
	const said = cliLine("recording on");
	await expect(page.getByTestId("recording-line")).toHaveText(said as string);
	const posted = page.waitForResponse((answer) =>
		answer.url().endsWith("/api/record/off"),
	);
	await page.getByTestId("record-toggle").click();
	expect((await posted).status()).toBe(200);
	await expect(page.getByTestId("record-toggle")).toHaveAttribute(
		"aria-checked",
		"false",
	);
	// V4-7: off, the line under the switch is still the CLI's, naming the rec just kept
	const off = cliLine("recording: off");
	expect(off).toMatch(
		/^recording: off · rec \d+ kept \d+ runs? · nothing new is kept$/,
	);
	await expect(page.getByTestId("recording-line")).toHaveText(off as string);
	expect(gbench("record", "on").exit).toBe(0);
	await expect(page.getByTestId("record-toggle")).toHaveAttribute(
		"aria-checked",
		"true",
		{ timeout: 15_000 },
	);
});

test("15: each criterion's standing and the cases counted equal the CLI's; at 1920 the results and the first cases are in view", async ({
	page,
}) => {
	await page.setViewportSize(SIZES[0]);
	await page.goto(linkOf());
	await goTo(page, "exp:1/compare:1");
	const grid = page.locator('[data-component="CriterionGrid"]');
	await expect(grid).toBeVisible({ timeout: 30_000 });
	// biome-ignore lint/performance/useDomNodeTextContent: the page's text as the person sees it: what is hidden is no part of it
	const shownText = oneSpace(await page.locator("body").innerText());
	// the CLI's line a criterion counts its replays, "<name> (<grader>, <node>): v1 worse 1 · same 0 · better 8 · 9 replays"
	// (runs-cases-waves#D38); the page has the same counts in its row, after who answers and, under six cases, no word of result
	const criteria = gbench("show", "exp:1/compare:1")
		.out.split("\n")
		.map(oneSpace)
		.flatMap((line) => {
			const [, name, by, worse, same, better] =
				/^(\S+) \((pairwise|programmatic|rule)[^)]*\): .*?worse (\d+) · same (\d+) · better (\d+) · \d+ replays?/.exec(
					line,
				) ?? [];
			return name
				? [
						{
							name,
							by: by === "pairwise" ? "judge" : "check",
							worse,
							same,
							better,
						},
					]
				: [];
		});
	expect(criteria.map(({ name }) => name)).toEqual(["clear", "short"]);
	for (const { name, by, worse, same, better } of criteria) {
		const cells = grid.locator(`[data-line="${name}"] > *`);
		for (const [at, words] of [by, "first look", worse, same, better].entries())
			await expect(cells.nth(at + 1)).toHaveText(words as string);
	}
	// the cases counted alike: "6 cases" in both
	const cases = /(\d+ cases) from/.exec(
		gbench("show", "exp:1/compare:1").out,
	)?.[1];
	expect(shownText).toContain(cases as string);
	const inView = async (selector: string) => {
		const box = await page.locator(selector).first().boundingBox();
		return (
			box !== null && box.y >= 0 && box.y + box.height / 2 <= SIZES[0].height
		);
	};
	expect(await inView('[data-component="CriterionGrid"]')).toBe(true);
	expect(await inView('[data-component="CaseGrid"]')).toBe(true);
});

/** The cases' marks' words (mark-tips.ts), said only in each mark's own tip: no legend line anywhere. */
const LEGEND_WORDS = [
	"how much better",
	"its replays answered very differently",
	"the two judgments of a pair picked differently",
];
const UNSTABLE_TIP =
	"± unstable: its replays answered very differently, so one alone is not reliable";
const DISAGREED_TIP =
	"judgments disagreed: the two judgments of a pair picked differently, so it is not reliable";

/** Focus that the keyboard brought: a Tab first, so the page reads the next focus as the keyboard's. */
async function focusByKeyboard(page: Page, selector: string) {
	await page.keyboard.press("Tab");
	await page.locator(selector).first().focus();
}

test("21: the cases' marks have no legend line, in the cases nor in a pair; Δ, ± and the dashed outline each say it in their own tip, by focus and by hover", async ({
	page,
}) => {
	test.setTimeout(90_000);
	// the seeded cases are all steady: the first is read as unstable, the rest as recorded
	await page.route("**/api/comparisons/1", async (route) => {
		const response = await route.fetch();
		const detail = (await response.json()) as {
			cases: { unstable: boolean }[];
		};
		if (detail.cases[0]) detail.cases[0].unstable = true;
		await route.fulfill({ response, json: detail });
	});
	await page.setViewportSize({ width: 1536, height: 730 });
	await page.goto(linkOf());
	await goTo(page, "exp:1/compare:1");
	const tip = page.getByRole("tooltip");
	const cases = page.locator('[data-component="NodeCases"]');
	await expect(cases.locator(".xp-unstable")).toBeVisible({ timeout: 30_000 });
	for (const words of LEGEND_WORDS)
		await expect(cases).not.toContainText(words);

	await focusByKeyboard(page, ".xp-case-head .delta .term");
	await expect(tip).toHaveText(
		/^Δ how much better v1 is than original on \S+, in that case: −1 to \+1, above 0 better$/,
	);
	await focusByKeyboard(page, ".xp-unstable");
	await expect(tip).toHaveText(UNSTABLE_TIP);
	await focusByKeyboard(page, ".prow:has(.xp-split)");
	await expect(tip).toContainText(DISAGREED_TIP);
	await page.keyboard.press("Escape");
	await expect(tip).toHaveCount(0);

	await page.locator(".xp-case-head .delta .term").first().hover();
	await expect(tip).toContainText("Δ how much better v1 is than original");
	// over them all, in the band: pointed at, by the keyboard, pressed
	const overAll = page.locator('[data-component="CasesBand"] .delta .term');
	await page.locator(".xp-unstable").first().hover();
	await expect(tip).toHaveText(UNSTABLE_TIP);
	await overAll.hover();
	await expect(tip).toContainText("Δ how much better v1 is than original");
	await focusByKeyboard(page, '[data-component="CasesBand"] .delta .term');
	await expect(tip).toContainText("Δ how much better v1 is than original");
	await page.keyboard.press("Escape");
	await expect(tip).toHaveCount(0);
	await page.mouse.move(0, 0);
	await overAll.click();
	await expect(tip).toContainText("Δ how much better v1 is than original");
	await page.locator(".xp-unstable").first().hover();
	await expect(tip).toHaveText(UNSTABLE_TIP);
	await page.locator(".prow .xp-split").first().hover();
	await expect(tip).toContainText(DISAGREED_TIP);

	// an unstable case has its mark alone, whose tip says it; its head as tall as a steady one's
	const heads = page.locator('[data-component="CaseGrid"] .xp-case-head');
	const unstableHead = page.locator(".xp-case-head:has(.xp-unstable)");
	const steadyHead = page.locator(".xp-case-head:not(:has(.xp-unstable))");
	for (const width of [1536, 820, 390]) {
		await page.setViewportSize({ width, height: 800 });
		await expect(heads.first()).toBeVisible();
		await expect(page.locator(".xp-unstable").first()).toHaveText("±");
		const [unstable, steady] = await Promise.all([
			unstableHead.first().boundingBox(),
			steadyHead.first().boundingBox(),
		]);
		expect({ width, height: unstable?.height }).toEqual({
			width,
			height: steady?.height,
		});
	}

	// a pair open: no legend line over it; its dashed outline says it in its own tip
	await page.setViewportSize({ width: 1536, height: 730 });
	await page.locator(".prow:has(.xp-split)").first().click();
	const judges = page.locator('[data-component="JudgesWords"]');
	await expect(judges).toBeVisible({ timeout: 15_000 });
	for (const words of LEGEND_WORDS)
		await expect(page.locator(".xp")).not.toContainText(words);
	await judges.locator(".xp-split").first().hover();
	await expect(tip).toContainText(DISAGREED_TIP);
});

test("20: at 1920 and 1536 nothing scrolls sideways, no word is cut, the keys reach every control with a visible focus, 4.5:1", async ({
	page,
}) => {
	test.setTimeout(180_000);
	await page.goto(linkOf());
	for (const size of SIZES) {
		await page.setViewportSize(size);
		for (const address of [
			"experiments",
			"exp:1/compare:1",
			"agent_js/ok",
			"labs:",
		]) {
			await goTo(page, address);
			await page.waitForTimeout(800);
			const problems = await page.evaluate(() => {
				const found: string[] = [];
				const root = document.documentElement;
				if (root.scrollWidth > root.clientWidth + 1)
					found.push(
						`scrolls sideways: ${root.scrollWidth} > ${root.clientWidth}`,
					);
				// a long description may end in an ellipsis
				const isLong = (element: Element) =>
					element.closest(
						"[data-long], .dg-read, .lab-answer, pre, code.json, .json-viewer, .call-block, textarea, select",
					);
				for (const element of document.querySelectorAll<HTMLElement>(
					"body *",
				)) {
					const style = getComputedStyle(element);
					if (style.visibility === "hidden" || style.display === "none")
						continue;
					if (!element.offsetParent && style.position !== "fixed") continue;
					const cuts =
						style.textOverflow === "ellipsis" &&
						element.scrollWidth > element.clientWidth + 1;
					if (cuts && !isLong(element) && element.textContent?.trim())
						found.push(`cut: ${element.textContent.trim().slice(0, 60)}`);
				}
				return found;
			});
			expect.soft({ size: size.width, address, problems }).toEqual({
				size: size.width,
				address,
				problems: [],
			});
		}
	}
	// the keys: every stop has a visible focus
	await page.setViewportSize(SIZES[0]);
	await goTo(page, "exp:1/compare:1");
	await page.locator("body").click({ position: { x: 1, y: 1 } });
	const unseen: string[] = [];
	for (let stop = 0; stop < 40; stop++) {
		await page.keyboard.press("Tab");
		const focus = await page.evaluate(() => {
			const element = document.activeElement as HTMLElement | null;
			if (!element || element === document.body) return null;
			const style = getComputedStyle(element);
			const shown =
				(style.outlineStyle !== "none" && style.outlineWidth !== "0px") ||
				style.boxShadow !== "none";
			const box = element.getBoundingClientRect();
			return {
				what: `${element.tagName.toLowerCase()} ${(element.textContent ?? "").trim().slice(0, 30)}`,
				ok: shown && box.width > 0 && box.height > 0,
			};
		});
		if (focus && !focus.ok) unseen.push(focus.what);
	}
	expect.soft(unseen).toEqual([]);
	// 4.5:1 for the words on their own background, in both themes
	for (const colorScheme of ["light", "dark"] as const) {
		await page.evaluate((theme) => {
			document.documentElement.dataset.theme = theme;
		}, colorScheme);
		await page.waitForTimeout(400);
		const low = await page.evaluate(() => {
			const rgb = (color: string) =>
				(color.match(/[\d.]+/g) ?? []).map(Number) as number[];
			const lum = ([r = 0, g = 0, b = 0]: number[]) => {
				const c = [r, g, b].map((v) => {
					const s = v / 255;
					return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
				}) as [number, number, number];
				return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
			};
			const backgroundOf = (element: Element | null): number[] => {
				for (let at = element; at; at = at.parentElement) {
					const [r, g, b, a = 1] = rgb(getComputedStyle(at).backgroundColor);
					if (a > 0.5 && getComputedStyle(at).backgroundImage === "none")
						return [r ?? 0, g ?? 0, b ?? 0];
					if (getComputedStyle(at).backgroundImage !== "none") return [];
				}
				return rgb(getComputedStyle(document.body).backgroundColor);
			};
			const found: string[] = [];
			for (const element of document.querySelectorAll<HTMLElement>("body *")) {
				const own = [...element.childNodes].some(
					(node) => node.nodeType === 3 && node.textContent?.trim(),
				);
				if (!own || !element.getClientRects().length) continue;
				const style = getComputedStyle(element);
				if (style.visibility === "hidden" || Number(style.opacity) < 1)
					continue;
				if (element.closest("[disabled], [aria-disabled='true']")) continue;
				const back = backgroundOf(element);
				if (!back.length) continue;
				const [high, lowL] = [lum(rgb(style.color)), lum(back)].sort(
					(a, b) => b - a,
				) as [number, number];
				const ratio = (high + 0.05) / (lowL + 0.05);
				const large =
					Number.parseFloat(style.fontSize) >= 24 ||
					(Number.parseFloat(style.fontSize) >= 18.66 &&
						Number(style.fontWeight) >= 700);
				if (ratio < (large ? 3 : 4.5))
					found.push(
						`${ratio.toFixed(2)}: ${(element.textContent ?? "").trim().slice(0, 40)}`,
					);
			}
			return found;
		});
		expect.soft({ colorScheme, low }).toEqual({ colorScheme, low: [] });
	}
});

test("18: a bench with no hub of its own home (NO_HUB) shows no hub button", async ({
	page,
}) => {
	await page.setViewportSize(SIZES[0]);
	await page.goto(linkOf());
	await showGraph(page, "agent_js");
	await expect(
		page.locator('[data-component="all-projects-link"]'),
	).toHaveCount(0);
});

test("17: a stop says disconnected, a start says restarted; the console stays quiet meanwhile", async ({
	page,
}) => {
	test.setTimeout(180_000);
	await page.setViewportSize(SIZES[0]);
	const pageErrors: string[] = [];
	// each console error with when it came, from the stop on, and the address it was about
	const consoleErrors: { at: number; path: string }[] = [];
	let stoppedAt = Number.POSITIVE_INFINITY;
	page.on("pageerror", (error) => pageErrors.push(error.message));
	page.on("console", (message) => {
		if (message.type() !== "error") return;
		const { url } = message.location();
		consoleErrors.push({
			at: Date.now() - stoppedAt,
			path: url ? new URL(url).pathname : message.text(),
		});
	});
	const url = linkOf();
	await page.goto(url);
	await showGraph(page, "agent_js");
	stoppedAt = Date.now();
	expect(gbench("--stop").exit).toBe(0);
	// the dot greys after the third refusal, the asks 2 then 4 then 8 s apart: about 14 s after the stop
	await expect(page.getByTestId("disconnected-banner")).toBeVisible({
		timeout: 30_000,
	});
	// 30 s down, counted from the stop itself: asked at 2, 4, 8, 16 s (V2-25), never every 2 s. Counted from the banner
	// instead, the window was the banner's 14 s and 30 s more, the asks of 16 s later fell in or out of it by a second,
	// and the count stood at the bound: 9 or 10 alone, 11 to 15 in a busy run (CI 51252535715, 51261097648, 51273973837)
	await page.waitForTimeout(Math.max(0, stoppedAt + 30_000 - Date.now()));
	const whileDown = consoleErrors.filter(({ at }) => at >= 0 && at <= 30_000);
	expect(linkOf()).toBe(url);
	await expect(page.getByTestId("restarted-banner")).toBeVisible({
		timeout: 45_000,
	});
	expect(pageErrors).toEqual([]);
	expect(consoleErrors.filter(({ at }) => at < 0)).toEqual([]);
	// the state's poll and the live feed, each at most 5 tries in those 30 s (the feed's drop at the stop is its first);
	// any other read that was under way when the bench stopped fails once, never again
	const triesOf = (path: string) =>
		whileDown.filter((each) => each.path === path).length;
	expect(triesOf("/api/state")).toBeLessThanOrEqual(5);
	expect(triesOf("/api/live")).toBeLessThanOrEqual(5);
	const others = whileDown.filter(
		({ path }) => path !== "/api/state" && path !== "/api/live",
	);
	expect(
		others.filter(
			(each, at) => others.findIndex(({ path }) => path === each.path) !== at,
		),
	).toEqual([]);
});

test("13: record off and on, and purges, show live: the switch, 0 runs, a purged experiment gone with its next step", async ({
	page,
}) => {
	test.setTimeout(120_000);
	await page.setViewportSize(SIZES[0]);
	await page.goto(linkOf());
	await showGraph(page, "agent_js");
	const toggle = page.getByTestId("record-toggle");
	expect(gbench("record", "off").exit).toBe(0);
	await expect(toggle).toHaveAttribute("aria-checked", "false", {
		timeout: 15_000,
	});
	expect(gbench("record", "on").exit).toBe(0);
	await expect(toggle).toHaveAttribute("aria-checked", "true", {
		timeout: 15_000,
	});
	await goTo(page, "exp:1");
	await expect(page.locator('[data-component="ExperimentHead"]')).toBeVisible();
	// a running experiment is ended before its purge ("gbench finish ends it for free")
	gbench("finish");
	const purged = gbench("purge", "exp:1", "--ok", "yes, the checklist");
	expect(purged.exit, purged.said).toBe(0);
	const gone = page.getByTestId("experiment-missing");
	await expect(gone).toBeVisible({ timeout: 15_000 });
	await expect(gone).toContainText(/gbench|ask your agent|next/i);
	expect(gbench("purge", "--all", "--ok", "yes, the checklist").exit).toBe(0);
	await showGraph(page, "agent_js");
	await expect(page.getByTestId("sidebar-graph-agent_js")).toContainText(
		"0 runs",
		{ timeout: 15_000 },
	);
});

test("19: the index, on this home's hub at its own port, lists the project; at 820 and 390 its state never runs over the budget or the size (V2-33)", async ({
	page,
}) => {
	test.setTimeout(90_000);
	const port = await new Promise<number>((done) => {
		const server = createServer().listen(0, "127.0.0.1", () => {
			const { port: free } = server.address() as { port: number };
			server.close(() => done(free));
		});
	});
	const hub = spawn("bun", [entry, "__serve-hub", String(port)], {
		cwd: scratch,
		env: environment,
		windowsHide: true,
		stdio: "ignore",
	});
	processes.push(hub);
	const url = `http://127.0.0.1:${port}`;
	await untilAnswers(url, 30_000);
	await page.goto(url);
	const row = page.getByTestId("repository-row").first();
	await expect(row).toBeVisible({ timeout: 30_000 });
	for (const width of [820, 390]) {
		await page.setViewportSize({ width, height: 800 });
		await page.waitForTimeout(300);
		const overlaps = await page.evaluate(() => {
			const found: string[] = [];
			for (const line of document.querySelectorAll(".hubrow:not(.hubhead)")) {
				const cells = [...line.children].filter(
					(cell) => (cell as HTMLElement).offsetParent !== null,
				);
				const words = [...line.querySelectorAll(".hubname > *")];
				for (const word of words)
					for (const cell of cells.slice(1)) {
						const [a, b] = [
							word.getBoundingClientRect(),
							cell.getBoundingClientRect(),
						];
						const meets =
							a.width > 0 &&
							b.width > 0 &&
							a.left < b.right &&
							b.left < a.right &&
							a.top < b.bottom &&
							b.top < a.bottom;
						if (meets && cell.textContent?.trim())
							found.push(
								`${(word.textContent ?? "").trim().slice(0, 30)} over ${(cell.textContent ?? "").trim().slice(0, 30)}`,
							);
					}
			}
			return found;
		});
		expect({ width, overlaps }).toEqual({ width, overlaps: [] });
	}
});
