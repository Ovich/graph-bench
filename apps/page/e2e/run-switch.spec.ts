import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type {
	CallRow,
	InstanceState,
	RunDetail,
	RunSummary,
} from "@graph-bench/contracts";
import { expect, type Page, test } from "@playwright/test";

// A run switch never shows the previous run's numbers (experience-fixes#D13, #D22): the page's read API answers are
// stood in for, the picked run's held back, so the frame between the click and its answer is the one checked.
// The instance runs under a scratch HOME; no graph server and no model are needed, and none served here is read.
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");
const GRAPH = "switch_graph";
const HELD_MS = 1_500;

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

async function standInForTheReadApi(page: Page) {
	// The live seq and Activity are stood in too: whatever this machine serves (an instance attaches localhost:2024
	// at its start) never ticks the page or moves it while the held answer is awaited.
	await page.route("**/api/live", (route) =>
		route.fulfill({
			contentType: "text/event-stream",
			body: 'retry: 600000\ndata: {"seq":1}\n\n',
		}),
	);
	await page.route("**/api/activity*", (route) => route.fulfill({ json: [] }));
	await page.route("**/api/state", async (route) => {
		const real = (await (await route.fetch()).json()) as InstanceState;
		const state: InstanceState = {
			...real,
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
					],
				},
			],
		};
		await route.fulfill({ json: state });
	});
	await page.route("**/api/runs?graph=*", (route) =>
		route.fulfill({ json: [newer, older] satisfies RunSummary[] }),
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
	await page.route(`**/api/graphs/${GRAPH}/structure*`, (route) =>
		route.fulfill({ status: 404, body: "no structure here" }),
	);
}

test("a run switch shows a skeleton, never the previous run's numbers", async ({
	page,
}) => {
	const scratch = mkdtempSync(join(tmpdir(), "gbench-e2e-switch-"));
	const environment = { ...process.env, HOME: scratch, USERPROFILE: scratch };
	const gbench = (...args: string[]) =>
		spawnSync("bun", [entry, ...args], {
			cwd: scratch,
			windowsHide: true,
			env: environment,
			encoding: "utf8",
			timeout: 45_000,
		});
	try {
		const opened = JSON.parse(gbench("--json").stdout) as {
			data: { link: string };
		};
		await standInForTheReadApi(page);
		await page.goto(opened.data.link);
		await page.getByTestId(`sidebar-graph-${GRAPH}`).click();
		await page.getByTestId("tool-tab-calls").click();
		await expect(page.getByTestId("run-calls")).toHaveText("3");
		await expect(page.getByTestId("call-row")).toHaveCount(3);

		await page.getByTestId("run-picker-button").click();
		await page
			.getByTestId("run-menu")
			.getByRole("menuitem")
			.filter({ hasText: "r1" })
			.click();

		// Between the click and r1's answer: the skeleton, none of r2's numbers or rows.
		await expect(page.getByTestId("summary-strip-skeleton")).toBeVisible();
		await expect(page.getByTestId("summary-strip")).toHaveCount(0);
		await expect(page.getByTestId("call-row")).toHaveCount(0);
		await expect(page.getByText("newer_node")).toHaveCount(0);
		await expect(page.getByTestId("calls-empty")).toHaveCount(0);

		// r1's answer arrives: its own numbers and rows.
		await expect(page.getByTestId("summary-strip")).toHaveAttribute(
			"data-run",
			"r1",
		);
		await expect(page.getByTestId("run-calls")).toHaveText("1");
		await expect(page.getByTestId("run-cost")).toHaveText("$0.750");
		await expect(page.getByTestId("call-row")).toHaveCount(1);
		await expect(page.getByText("older_node")).toBeVisible();
	} finally {
		gbench("--stop");
	}
});
