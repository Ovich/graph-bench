import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { needsExampleGraph, showGraph } from "./example-graph";

// The Graph tool on a review run (see-graph#D26, US3): drawn from /graph, `approve` lit interrupted, the resume line shown.
// Needs a served example: GBENCH_EXAMPLE_JS or GBENCH_EXAMPLE_PY (see-graph#D36).
const examples = [
	["review_js", process.env.GBENCH_EXAMPLE_JS],
	["review_py", process.env.GBENCH_EXAMPLE_PY],
] as const;
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");

let stopBench: (() => void) | undefined;
test.afterEach(() => {
	stopBench?.();
	stopBench = undefined;
});
for (const [graphId, url] of examples) {
	test(`${graphId}: a run stopped at approve is drawn with approve interrupted and its resume line`, async ({
		page,
	}) => {
		test.skip(
			!url,
			`${graphId}'s example is not served: set GBENCH_EXAMPLE_${graphId.endsWith("js") ? "JS" : "PY"}`,
		);
		await needsExampleGraph(url, graphId);
		const scratch = mkdtempSync(join(tmpdir(), "gbench-e2e-"));
		const environment = {
			...process.env,
			HOME: scratch,
			USERPROFILE: scratch,
			GBENCH_NO_HUB: "1",
		};
		const gbench = (...args: string[]) => {
			const ran = spawnSync("bun", [entry, ...args], {
				cwd: scratch,
				windowsHide: true,
				env: environment,
				encoding: "utf8",
				timeout: 100_000,
			});
			return { exit: ran.status, out: ran.stdout };
		};
		// stopped after the test, a timed-out one too: its own body is abandoned there
		stopBench = () => gbench("--stop");
		expect(gbench("attach", url as string).exit).toBe(0);
		expect(gbench("record", "on").exit).toBe(0);
		// a first run with no cap set goes only on a yes (CLI decision 2)
		const ran = gbench(
			"run",
			graphId,
			"--input",
			"@example",
			"--ok",
			"the stand-in costs nothing",
		);
		test.skip(
			ran.out.includes("not yet: sprint"),
			"gbench run is not built yet",
		);
		expect(ran.exit).toBe(6);
		const opened = JSON.parse(gbench("--json").out) as {
			data: { url: string };
		};
		await page.goto(opened.data.url);
		await showGraph(page, graphId);
		await page.getByTestId("graph-run").last().click();
		await expect(page.getByTestId("graph-picture")).toBeVisible();
		await expect(page.locator('[data-node="draft"]')).toBeVisible();
		await expect(page.locator('[data-node="approve"]')).toHaveAttribute(
			"data-state",
			"interrupted",
		);
		await expect(page.getByTestId("resume-line")).toContainText(
			`gbench resume ${graphId}/thread:`,
		);
	});
}
