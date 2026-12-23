import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type {
	InstanceState,
	RunListing,
	RunSummary,
} from "@graph-bench/contracts";
import { expect, type Page, test } from "@playwright/test";

// Now (doc 1374): every graph's runs as they are recorded, by turn. The instance's state is stood in for with an app
// walk (application with its nested runs, an intake turn), switched while the page is open; the live feed asks the page
// to read it again every 250 ms, as the bench's does on each record.
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");
const GRAPHS = ["application", "brief_phase", "intake", "profile_reading"];

const agoIso = (ms: number) => new Date(Date.now() - ms).toISOString();
const runOf = (
	graphId: string,
	name: string,
	startedMsAgo: number,
	more: Partial<RunListing> = {},
): RunListing => ({
	graphId,
	name,
	threadId: "8f2c0000",
	status: "success",
	startedAt: agoIso(startedMsAgo),
	endedAt: agoIso(startedMsAgo - 5_000),
	byBench: false,
	startedBy: "app",
	calls: 2,
	...more,
});
const calledBy = (graphId: string, name: string) => ({
	nestedIn: { graphId, name, startedBy: "app", byBench: false },
});

/** An earlier turn of another thread, all done, ten minutes ago. */
const EARLIER: RunListing[] = [
	runOf("intake", "r88", 600_000, { threadId: "41ad0000" }),
];
/** The live turn: application, profile_reading called by it and done, brief_phase running after it. */
const liveTurnOf = (): RunListing[] => [
	runOf("brief_phase", "r172", 3_000, {
		...calledBy("application", "r235"),
		status: "running",
		endedAt: undefined,
	}),
	runOf("profile_reading", "r171", 40_000, calledBy("application", "r235")),
	runOf("application", "r235", 60_000, {
		status: "running",
		endedAt: undefined,
	}),
];

/** What the stand-in serves, switched by the test. */
const served = { runs: EARLIER, recordingOn: true };

async function standInForTheBench(page: Page) {
	let seq = 1;
	await page.route("**/api/live", (route) =>
		route.fulfill({
			contentType: "text/event-stream",
			body: `retry: 250\ndata: {"seq":${seq++}}\n\n`,
		}),
	);
	await page.route("**/api/activity*", (route) => route.fulfill({ json: [] }));
	await page.route("**/api/state", async (route) => {
		const real = (await (await route.fetch()).json()) as InstanceState;
		await route.fulfill({
			json: {
				...real,
				recording: { ...real.recording, on: served.recordingOn },
				servers: [
					{
						// the app's own "server" (contracts' APP_RUNS_URL; the e2e reads no value of the contracts)
						url: "app:",
						language: "js",
						up: true,
						state: "up",
						graphs: GRAPHS.map((graph_id) => ({
							graph_id,
							assistant_id: graph_id,
							name: graph_id,
							state: "up" as const,
							runCount: served.runs.filter((run) => run.graphId === graph_id)
								.length,
						})),
					},
				],
				runs: served.runs,
			} satisfies InstanceState,
		});
	});
	await page.route("**/api/runs?graph=*", (route) => {
		const graph = new URL(route.request().url()).searchParams.get("graph");
		route.fulfill({
			json: served.runs.filter((run) => run.graphId === graph).map(summaryOf),
		});
	});
	await page.route(/\/api\/runs\/[^/]+\/[^/?]+$/, (route) => {
		const [, graph, name] =
			/\/api\/runs\/([^/]+)\/([^/?]+)$/.exec(route.request().url()) ?? [];
		const run = served.runs.find(
			(each) => each.graphId === graph && each.name === name,
		);
		return run
			? route.fulfill({
					json: { ...summaryOf(run), tasks: [], checkpoints: [] },
				})
			: route.fulfill({ status: 404, body: "no such run" });
	});
	await page.route(/\/api\/runs\/[^/]+\/[^/]+\/calls/, (route) =>
		route.fulfill({ json: [] }),
	);
}

const summaryOf = (run: RunListing): RunSummary => ({
	...run,
	address: `${run.graphId}/${run.name}`,
	runId: `${run.graphId}-${run.name}`,
	tools: 0,
	callsFrom: "stream",
	readFromState: null,
});

function bench(scratch: string) {
	// a project folder of its own: the home itself is no project (T15)
	const project = join(scratch, "project");
	mkdirSync(project);
	const gbench = (...args: string[]) =>
		spawnSync("bun", [entry, ...args], {
			cwd: project,
			windowsHide: true,
			env: {
				...process.env,
				HOME: scratch,
				USERPROFILE: scratch,
				GBENCH_NO_HUB: "1",
				GBENCH_NO_DISCOVER: "1",
			},
			encoding: "utf8",
			timeout: 45_000,
		});
	const opened = JSON.parse(gbench("--json").stdout) as {
		data: { url: string };
	};
	return { url: opened.data.url, stop: () => gbench("--stop") };
}

let instance: ReturnType<typeof bench>;
test.beforeAll(() => {
	instance = bench(mkdtempSync(join(tmpdir(), "gbench-e2e-now-")));
});
test.afterAll(() => instance?.stop());
test.beforeEach(async ({ page }) => {
	served.runs = EARLIER;
	served.recordingOn = true;
	await standInForTheBench(page);
});

const rowsShown = (page: Page) =>
	page
		.getByTestId("now-run")
		.evaluateAll((rows) =>
			rows.map((row) => row.querySelector("code")?.textContent ?? ""),
		);

test("a live turn appears on Now within 2 s of its start; nested runs in call order; the header counts it", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await page.setViewportSize({ width: 1536, height: 730 });
	await page.goto(instance.url);
	await page.getByTestId("now-entry").click();
	await expect(page.getByTestId("now-view")).toBeVisible();
	await expect(page.getByTestId("now-quiet")).toContainText("no run right now");
	served.runs = [...liveTurnOf(), ...EARLIER];
	await expect(
		page.getByTestId("now-run").filter({ hasText: "application/r235" }),
	).toBeVisible({ timeout: 2_000 });
	expect(await rowsShown(page)).toEqual([
		"application/r235",
		"profile_reading/r171",
		"brief_phase/r172",
		"intake/r88",
	]);
	await expect(page.getByTestId("live-now")).toContainText("2 runs live");
	await expect(
		page.getByTestId("sidebar-graph-application").getByTestId("pulse"),
	).toBeVisible();
	await expect(page.getByTestId("sidebar-graph-intake")).toContainText("ago");
});

test("the thread filter follows one conversation; a row opens its run on Calls", async ({
	page,
}) => {
	test.setTimeout(90_000);
	served.runs = [...liveTurnOf(), ...EARLIER];
	await page.setViewportSize({ width: 1920, height: 950 });
	await page.goto(instance.url);
	await page.getByTestId("live-now").click();
	await expect(page.getByTestId("now-run")).toHaveCount(4);
	await page.getByTestId("now-thread").selectOption("41ad0000");
	expect(await rowsShown(page)).toEqual(["intake/r88"]);
	await page.getByTestId("now-thread").selectOption("");
	await page
		.getByTestId("now-run")
		.filter({ hasText: "profile_reading/r171" })
		.click();
	await expect(page.getByTestId("graph-name")).toHaveText("profile_reading");
	await expect(page.getByTestId("tool-tab-calls")).toHaveAttribute(
		"aria-selected",
		"true",
	);
});

test("the open link lands on Now while a run started in the last 2 min, else as before", async ({
	page,
}) => {
	test.setTimeout(90_000);
	served.runs = [...liveTurnOf(), ...EARLIER];
	await page.goto(instance.url);
	await expect(page.getByTestId("now-view")).toBeVisible();
	// a page opened at an address stays there, however many reads come after, runs arriving or not
	await page.goto("about:blank");
	await page.goto(`${instance.url}#experiments`);
	await expect(page.getByTestId("experiments-entry")).toHaveClass(/\bon\b/);
	await page.waitForTimeout(1_500);
	await expect(page.getByTestId("now-view")).toHaveCount(0);
	expect(await page.evaluate(() => location.hash)).toBe("#experiments");
	served.runs = EARLIER;
	await page.goto("about:blank");
	await page.goto(instance.url);
	await expect(page.getByTestId("app-shell")).toBeVisible();
	await expect(page.getByTestId("graph-name")).toBeVisible();
	await expect(page.getByTestId("now-view")).toHaveCount(0);
	// recording off: never Now, however new the run
	served.runs = [...liveTurnOf(), ...EARLIER];
	served.recordingOn = false;
	await page.goto("about:blank");
	await page.goto(instance.url);
	await expect(page.getByTestId("graph-name")).toBeVisible();
	await expect(page.getByTestId("now-view")).toHaveCount(0);
});

test("no sideways scroll at 390, nor at the two sizes that decide", async ({
	page,
}) => {
	test.setTimeout(90_000);
	served.runs = [...liveTurnOf(), ...EARLIER];
	for (const viewport of [
		{ width: 390, height: 720 },
		{ width: 1536, height: 730 },
		{ width: 1920, height: 950 },
	]) {
		await page.setViewportSize(viewport);
		await page.goto(instance.url);
		await page.getByTestId("live-now").click();
		await expect(page.getByTestId("now-run")).toHaveCount(4);
		const sideways = await page.evaluate(
			() =>
				document.documentElement.scrollWidth -
				document.documentElement.clientWidth,
		);
		expect(sideways, `${viewport.width}`).toBeLessThanOrEqual(0);
	}
});

test("every control of Now is reached by the keyboard, and Enter on a row opens it", async ({
	page,
}) => {
	test.setTimeout(90_000);
	served.runs = [...liveTurnOf(), ...EARLIER];
	await page.setViewportSize({ width: 1536, height: 730 });
	await page.goto(instance.url);
	await page.getByTestId("live-now").click();
	await expect(page.getByTestId("now-run")).toHaveCount(4);
	const reached = new Set<string>();
	for (let press = 0; press < 80 && reached.size < 4; press++) {
		await page.keyboard.press("Tab");
		const testId = await page.evaluate(
			() => document.activeElement?.getAttribute("data-testid") ?? "",
		);
		if (["now-entry", "live-now", "now-thread", "now-run"].includes(testId))
			reached.add(testId);
	}
	expect([...reached].sort()).toEqual([
		"live-now",
		"now-entry",
		"now-run",
		"now-thread",
	]);
	await page.getByTestId("now-run").first().focus();
	await page.keyboard.press("Enter");
	await expect(page.getByTestId("now-view")).toHaveCount(0);
	await expect(page.getByTestId("tool-tab-calls")).toHaveAttribute(
		"aria-selected",
		"true",
	);
});
