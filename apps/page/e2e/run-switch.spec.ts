import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type {
	ActivityRow,
	CallRow,
	InstanceState,
	RecordingSummary,
	RunDetail,
	RunListing,
	RunSummary,
} from "@graph-bench/contracts";
import { expect, type Page, test } from "@playwright/test";

// A run switch never shows the previous run's numbers (experience-fixes#D13, #D22): the page's read API answers are
// stood in for, the picked run's held back, so the frame between the click and its answer is the one checked.
// The instance runs under a scratch HOME; no graph server and no model are needed, and none served here is read.
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");

/** gbench run in a project folder of its own under a scratch home: the home itself is no project (T15). */
function scratchBench(prefix: string) {
	const home = mkdtempSync(join(tmpdir(), prefix));
	const project = join(home, "project");
	mkdirSync(project);
	const gbench = (...args: string[]) =>
		spawnSync("bun", [entry, ...args], {
			cwd: project,
			windowsHide: true,
			env: {
				...process.env,
				HOME: home,
				USERPROFILE: home,
				GBENCH_NO_HUB: "1",
			},
			encoding: "utf8",
			timeout: 45_000,
		});
	return { gbench, home, project };
}
const recordsEntry = resolve(import.meta.dirname, "../../gbench/src/records");
const GRAPH = "switch_graph";
const HELD_MS = 1_500;
// A second graph with a run, its runs held back: the jump's skeleton is the frame checked (v2-F11).
const JUMP_GRAPH = "jump_graph";

const runOf = (name: string, cost: number, calls: number): RunDetail => ({
	graphId: GRAPH,
	name,
	address: `${GRAPH}/${name}`,
	threadId: `thread-${name}`,
	runId: `run-${name}`,
	status: "success",
	startedBy: "graph-bench",
	byBench: true,
	startedAt: "2026-12-05T07:55:00.000Z",
	endedAt: "2026-12-05T07:55:02.000Z",
	calls,
	tools: 0,
	callsFrom: "stream",
	readFromState: null,
	cost,
	readShare: null,
	tasks: [],
	checkpoints: [],
	worktree: "",
	commit: "",
});

const rowsOf = (run: string, count: number, node: string): CallRow[] =>
	Array.from({ length: count }, (_, at) => {
		const number = String(at + 1).padStart(4, "0");
		return {
			seq: at + 1,
			kind: "model",
			n: at + 1,
			number,
			address: `${GRAPH}/${run}/${number}`,
			node,
			path: [node],
			step: at + 1,
			model: "claude-stub",
			state: "ended",
			source: "live",
			sentAt: "2026-12-05T07:55:01.000Z",
			tookMs: 100,
			inputTokens: 10,
			outputTokens: 5,
			tags: [],
			cost: 0.5,
		} as CallRow;
	});

const newer = runOf("r2", 0.25, 3);
const older = runOf("r1", 0.75, 1);
const jumped: RunDetail = {
	...runOf("r1", 0.1, 0),
	graphId: JUMP_GRAPH,
	address: `${JUMP_GRAPH}/r1`,
};

async function standInForTheReadApi(
	page: Page,
	activity: ActivityRow[] = [],
	/** The runs its records say there are: a page that lands goes to the newest. */
	runs: RunDetail[] = [],
) {
	// The live seq and Activity are stood in too: whatever this machine serves (an instance attaches localhost:2024
	// at its start) never ticks the page or moves it while the held answer is awaited.
	await page.route("**/api/live", (route) =>
		route.fulfill({
			contentType: "text/event-stream",
			body: 'retry: 600000\ndata: {"seq":1}\n\n',
		}),
	);
	await page.route("**/api/activity*", (route) =>
		route.fulfill({ json: activity }),
	);
	await page.route("**/api/state", async (route) => {
		const real = (await (await route.fetch()).json()) as InstanceState;
		const state: InstanceState = {
			...real,
			runs,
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
							runCount: 2,
						},
						{
							graph_id: JUMP_GRAPH,
							assistant_id: JUMP_GRAPH,
							name: JUMP_GRAPH,
							state: "up",
							runCount: 1,
						},
					],
				},
			],
		};
		await route.fulfill({ json: state });
	});
	// The run picker's two levels (recording#D7): one recording holding both runs.
	const recording: RecordingSummary = {
		id: 1,
		name: "rec 1",
		startedAt: older.startedAt,
		live: true,
		runCount: 2,
		graphs: [GRAPH],
		bytes: 0,
		cut: 0,
	};
	const listed = (run: RunDetail): RunListing => ({
		graphId: run.graphId,
		name: run.name,
		threadId: run.threadId,
		status: run.status,
		startedAt: run.startedAt,
		recording: 1,
		byBench: true,
		startedBy: run.startedBy,
		calls: run.calls,
	});
	await page.route("**/api/recordings", (route) =>
		route.fulfill({ json: [recording] }),
	);
	await page.route("**/api/runs?recording=1", (route) =>
		route.fulfill({ json: [listed(newer), listed(older)] }),
	);
	await page.route(`**/api/runs?graph=${GRAPH}`, (route) =>
		route.fulfill({ json: [newer, older] satisfies RunSummary[] }),
	);
	await page.route(`**/api/runs?graph=${JUMP_GRAPH}`, async (route) => {
		await new Promise((done) => setTimeout(done, HELD_MS));
		await route.fulfill({ json: [jumped] satisfies RunSummary[] });
	});
	await page.route(`**/api/runs/${JUMP_GRAPH}/r1*`, (route) =>
		route.fulfill({
			json: route.request().url().endsWith("/calls") ? [] : jumped,
		}),
	);
	await page.route(`**/api/runs/${GRAPH}/r2`, (route) =>
		route.fulfill({ json: newer }),
	);
	await page.route(`**/api/runs/${GRAPH}/r2/calls`, (route) =>
		route.fulfill({ json: rowsOf("r2", 3, "newer_node") }),
	);
	// The picked run's answers come late: the frame before them is the one under test.
	await page.route(`**/api/runs/${GRAPH}/r1`, async (route) => {
		await new Promise((done) => setTimeout(done, HELD_MS));
		await route.fulfill({ json: older });
	});
	await page.route(`**/api/runs/${GRAPH}/r1/calls`, async (route) => {
		await new Promise((done) => setTimeout(done, HELD_MS));
		await route.fulfill({ json: rowsOf("r1", 1, "older_node") });
	});
	await page.route("**/api/graphs/*/structure*", (route) =>
		route.fulfill({ status: 404, body: "no structure here" }),
	);
}

test("a run switch shows a skeleton, never the previous run's numbers", async ({
	page,
}) => {
	const { gbench } = scratchBench("gbench-e2e-switch-");
	try {
		const opened = JSON.parse(gbench("--json").stdout) as {
			data: { url: string };
		};
		await standInForTheReadApi(page);
		await page.goto(opened.data.url);
		await page.getByTestId(`sidebar-graph-${GRAPH}`).click();
		await page.getByTestId("tool-tab-calls").click();
		await expect(page.getByTestId("run-details-button")).toContainText(
			"3 calls",
		);
		await expect(page.getByTestId("call-row")).toHaveCount(3);

		await page.getByTestId("run-picker-button").click();
		await page
			.getByTestId("run-menu")
			.getByRole("menuitem")
			.filter({ hasText: "r1" })
			.click();

		// Between the click and r1's answer: none of r2's numbers or rows, the header's facts not yet drawn.
		await expect(page.getByTestId("run-details-button")).toHaveCount(0);
		await expect(page.getByTestId("run-reading")).toContainText(
			"reading the run…",
		);
		await expect(
			page.getByTestId("run-reading").locator('[data-component="LoadingMark"]'),
		).toBeVisible();
		await expect(page.getByTestId("call-row")).toHaveCount(0);
		await expect(page.getByText("newer_node")).toHaveCount(0);
		await expect(page.getByTestId("calls-empty")).toHaveCount(0);

		// r1's answer arrives: its own numbers and rows.
		await expect(page.getByTestId("run-details-button")).toContainText(
			"1 call",
		);
		await expect(page.getByTestId("run-details-button")).toContainText("$0.75");
		await page.getByTestId("run-details-button").click();
		await expect(page.getByTestId("summary-strip")).toHaveAttribute(
			"data-run",
			"r1",
		);
		await page.getByTestId("run-details-button").click();
		await expect(page.getByTestId("call-row")).toHaveCount(1);
		await expect(page.getByText("older_node")).toBeVisible();

		// A jump to a graph whose runs are not read yet: the top bar says it reads them, never "no run yet" (v2-F11),
		// never a half-address `graph/…` (V3-15).
		await page.getByTestId(`sidebar-graph-${JUMP_GRAPH}`).click();
		await expect(page.getByTestId("run-picker")).toHaveText("reading runs…");
		await expect(page.getByText("no run yet")).toHaveCount(0);
		await expect(page.getByTestId("run-picker-button")).toContainText("r1");
	} finally {
		// a forwarded read still in flight must not fail the test when the bench stops
		await page.unrouteAll({ behavior: "ignoreErrors" });
		gbench("--stop");
	}
});

test("T51: a run whose reads are slower than the live seqs still comes: a seq in flight asks once more, never drops the read", async ({
	page,
}) => {
	const { gbench } = scratchBench("gbench-e2e-seqs-");
	try {
		const opened = JSON.parse(gbench("--json").stdout) as {
			data: { url: string };
		};
		await standInForTheReadApi(page);
		// a records change every 300 ms, as a server going down makes them: faster than r1's reads (HELD_MS)
		let seq = 1;
		await page.route("**/api/live", (route) =>
			route.fulfill({
				contentType: "text/event-stream",
				body: `retry: 300\ndata: {"seq":${++seq}}\n\n`,
			}),
		);
		await page.goto(opened.data.url);
		await page.getByTestId(`sidebar-graph-${GRAPH}`).click();
		await page.getByTestId("tool-tab-calls").click();
		await expect(page.getByTestId("run-details-button")).toContainText(
			"3 calls",
		);
		await page.getByTestId("run-picker-button").click();
		await page
			.getByTestId("run-menu")
			.getByRole("menuitem")
			.filter({ hasText: "r1" })
			.click();
		await expect(page.getByTestId("run-details-button")).toContainText(
			"1 call",
			{ timeout: 4 * HELD_MS },
		);
	} finally {
		gbench("--stop");
	}
});

// Every read of the run refused at some live seqs: what is shown stays, and is read again when the bench answers.
test("reads that fail keep the run on screen", async ({ page }) => {
	const { gbench } = scratchBench("gbench-e2e-kept-");
	try {
		const opened = JSON.parse(gbench("--json").stdout) as {
			data: { url: string };
		};
		await standInForTheReadApi(page);
		// the feed ends at each message: the browser asks again, and gets the next seq
		let seq = 1;
		await page.route("**/api/live", (route) =>
			route.fulfill({
				contentType: "text/event-stream",
				body: `retry: 200\ndata: {"seq":${seq++}}\n\n`,
			}),
		);
		await page.goto(opened.data.url);
		await page.getByTestId(`sidebar-graph-${GRAPH}`).click();
		await page.getByTestId("tool-tab-calls").click();
		await expect(page.getByTestId("call-row")).toHaveCount(3);
		let refused = 0;
		await page.route("**/api/runs**", (route) => {
			refused++;
			return route.abort();
		});
		await expect.poll(() => refused).toBeGreaterThan(6);
		await expect(page.getByTestId("run-picker-button")).toContainText("r2");
		await expect(page.getByTestId("run-details-button")).toContainText(
			"3 calls",
		);
		await expect(page.getByTestId("call-row")).toHaveCount(3);
	} finally {
		await page.unrouteAll({ behavior: "ignoreErrors" });
		gbench("--stop");
	}
});

// A reload lands where the hash says, its tool too, held as it was; never on the newest act (experience-fixes#D16, v2-F14).
// L-5: the run the page chose is in the hash, as the address bar says it, so a reload keeps that run.
test("a reload keeps the place, run and tool the hash names", async ({
	page,
}) => {
	const { gbench } = scratchBench("gbench-e2e-reload-");
	// The newest run and the newest act are the jump graph's: a page that follows lands there.
	const newestAct: ActivityRow = {
		seq: 1,
		at: "2026-12-05T07:56:00.000Z",
		kind: "verb",
		act: true,
		graphId: JUMP_GRAPH,
		run: "r1",
		command: `gbench run ${JUMP_GRAPH}`,
		text: "r1 ended",
	};
	const hashPlace = () =>
		page.evaluate(() => decodeURIComponent(location.hash.slice(1)));
	try {
		const opened = JSON.parse(gbench("--json").stdout) as {
			data: { url: string };
		};
		// with none on record the page opens on Experiments (runs-cases-waves#D36)
		await standInForTheReadApi(
			page,
			[newestAct],
			[older, newer, { ...jumped, startedAt: newestAct.at }],
		);
		await page.goto(opened.data.url);
		await expect(page.getByTestId("graph-name")).toHaveText(JUMP_GRAPH);
		await page.getByTestId(`sidebar-graph-${GRAPH}`).click();
		await page.getByTestId("tool-tab-cost").click();
		await expect(page.getByTestId("address-bar")).toContainText(`${GRAPH}/r2`);
		await expect.poll(hashPlace).toEqual(`${GRAPH}/r2?tool=cost`);
		expect(await page.evaluate(() => location.hash)).toBe(
			`#${GRAPH}/r2?tool=cost`,
		);

		const activityRead = page.waitForResponse("**/api/activity*");
		await page.reload();
		await activityRead;
		// The screen is the hash's place and tool, and stays so once Activity is read: the old act moves nothing.
		await expect(page.getByTestId("address-bar")).toContainText(`${GRAPH}/r2`);
		await expect(page.getByTestId("tool-tab-cost")).toHaveAttribute(
			"aria-selected",
			"true",
		);
		await expect(page.getByTestId("graph-name")).toHaveText(GRAPH);
		expect(await hashPlace()).toEqual(`${GRAPH}/r2?tool=cost`);
	} finally {
		// a forwarded read still in flight must not fail the test when the bench stops
		await page.unrouteAll({ behavior: "ignoreErrors" });
		gbench("--stop");
	}
});

/** The newest act is a lab's, as after a `resend`. */
const labAct: ActivityRow = {
	seq: 2,
	at: "2026-12-05T07:57:00.000Z",
	kind: "verb",
	command: "gbench resend a",
	text: "sent",
	act: true,
	lab: "a",
};

test("a fresh page lands on the newest act, a lab's, however late Activity answers; its line opens it again", async ({
	page,
}) => {
	const { gbench } = scratchBench("gbench-landing-");
	try {
		const opened = JSON.parse(gbench("--json").stdout) as {
			data: { url: string };
		};
		await standInForTheReadApi(page, [labAct]);
		await page.route("**/api/activity*", async (route) => {
			await new Promise((resolve) => setTimeout(resolve, HELD_MS));
			await route.fallback();
		});
		await page.setViewportSize({ width: 820, height: 844 });
		await page.goto(opened.data.url);
		const shown = () =>
			page.evaluate(() => decodeURIComponent(location.hash.slice(1)));
		const there = "lab:a";
		await expect.poll(shown).toEqual(there);

		await page.keyboard.press("g");
		await page.keyboard.press("Enter");
		await expect.poll(shown).not.toEqual(there);
		await page.getByTestId("activity-toggle").click();
		await page.getByTestId("activity-rows").getByRole("button").click();
		await expect.poll(shown).toEqual(there);
	} finally {
		// a forwarded read still in flight must not fail the test when the bench stops
		await page.unrouteAll({ behavior: "ignoreErrors" });
		gbench("--stop");
	}
});

test("an experiment's address holds no tool; an address typed over another is read as at load, with Back after each", async ({
	page,
}) => {
	const { gbench, home, project } = scratchBench("gbench-typed-");
	const hashPlace = () =>
		page.evaluate(() => decodeURIComponent(location.hash.slice(1)));
	const type = (key: string) =>
		page.evaluate((typed) => {
			location.hash = encodeURIComponent(typed);
		}, key);
	const experiment = "exp:1/setup";
	const run = `${GRAPH}/r2?tool=calls`;
	try {
		// the experiment is in the records: a link to one that is not keeps the page where it is
		const seeded = spawnSync(
			"bun",
			[
				"-e",
				`const { Records } = await import(${JSON.stringify(recordsEntry)});
const records = Records.open(process.cwd(), { ${process.env.GBENCH_HOME ? "" : `home: ${JSON.stringify(home)}, `}clock: () => new Date() });
records.experiments.add("Which plan is shorter?", {});
records.close();`,
			],
			{ cwd: project, encoding: "utf8", windowsHide: true },
		);
		expect(seeded.status, seeded.stderr).toBe(0);
		const opened = JSON.parse(gbench("--json").stdout) as {
			data: { url: string };
		};
		await standInForTheReadApi(page, [labAct]);
		await page.goto(`${opened.data.url}#${encodeURIComponent(experiment)}`);
		// an experiment's address names no tool, whichever one was shown before it
		await expect.poll(hashPlace).toEqual(experiment);

		// a run typed over the experiment: the run, on its tool; Back is the experiment
		await type(run);
		await expect(page.getByTestId("address-bar")).toContainText(`${GRAPH}/r2`);
		await expect(page.getByTestId("tool-tab-calls")).toHaveAttribute(
			"aria-selected",
			"true",
		);
		await page.goBack();
		await expect.poll(hashPlace).toEqual(experiment);
		await expect(page.getByTestId("address-bar")).not.toContainText(
			`${GRAPH}/r2`,
		);

		// the experiment typed over the run, with no tool kept beside it; Back is the run again
		await type(run);
		await expect(page.getByTestId("address-bar")).toContainText(`${GRAPH}/r2`);
		await type(experiment);
		await expect(page.getByTestId("address-bar")).not.toContainText(
			`${GRAPH}/r2`,
		);
		await expect.poll(hashPlace).toEqual(experiment);
		await page.goBack();
		await expect(page.getByTestId("address-bar")).toContainText(`${GRAPH}/r2`);
		await expect.poll(hashPlace).toEqual(run);
	} finally {
		await page.unrouteAll({ behavior: "ignoreErrors" });
		gbench("--stop");
	}
});

test("a tool's row has nothing to open: no pointer, no hover, a click opens nothing; the arrows pass it", async ({
	page,
}) => {
	const { gbench } = scratchBench("gbench-toolrow-");
	try {
		const opened = JSON.parse(gbench("--json").stdout) as {
			data: { url: string };
		};
		await standInForTheReadApi(page);
		const [first, second, third] = rowsOf("r2", 3, "newer_node") as [
			CallRow,
			CallRow,
			CallRow,
		];
		const tool: CallRow = {
			...second,
			seq: 2,
			kind: "tool",
			number: null,
			address: undefined,
			model: undefined,
			name: "word_count",
		};
		await page.route(`**/api/runs/${GRAPH}/r2/calls`, (route) =>
			route.fulfill({ json: [first, tool, { ...third, seq: 3 }] }),
		);
		await page.goto(opened.data.url);
		await page.getByTestId(`sidebar-graph-${GRAPH}`).click();
		await page.getByTestId("tool-tab-calls").click();
		const toolRow = page.locator('[data-testid="call-row"][data-kind="tool"]');
		await expect(toolRow).toHaveCount(1);
		await toolRow.hover();
		await expect(toolRow).toHaveCSS("cursor", "default");
		await expect(toolRow).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
		await toolRow.click();
		await expect(page.getByTestId("call-view")).toHaveCount(0);
		// the arrows still pass it
		await page.locator('[data-call="0001"]').focus();
		await page.keyboard.press("ArrowDown");
		await expect(toolRow).toBeFocused();
		await page.keyboard.press("ArrowDown");
		await expect(page.locator('[data-call="0003"]')).toBeFocused();
	} finally {
		await page.unrouteAll({ behavior: "ignoreErrors" });
		gbench("--stop");
	}
});
