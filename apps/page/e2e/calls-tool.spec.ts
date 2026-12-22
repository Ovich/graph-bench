import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { needsExampleGraph, showGraph } from "./example-graph";

// The Calls tool on research_js (calls#D21, US3): a call seen answering, then ended; one opened, the address set.
// Needs research_js served against the examples' stand-in, slowed (STUB_FIRST_MS=800): GBENCH_EXAMPLE_JS.
const url = process.env.GBENCH_EXAMPLE_JS;
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");

let stopBench: (() => void) | undefined;
test.afterEach(() => {
	stopBench?.();
	stopBench = undefined;
});
test("research_js: a call appears answering, fills when it ends, and opens at its address", async ({
	page,
}) => {
	test.setTimeout(90_000);
	await needsExampleGraph(url, "research_js");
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
			timeout: 60_000,
		});
		return { exit: ran.status, out: ran.stdout };
	};
	// stopped after the test, a timed-out one too: its own body is abandoned there
	stopBench = () => gbench("--stop");
	expect(gbench("attach", url as string).exit).toBe(0);
	// recording is off by default (recording#D1): the run is kept only once it is on
	expect(gbench("record", "on", "--ok", "yes").exit).toBe(0);
	const opened = JSON.parse(gbench("--json").out) as {
		data: { url: string };
	};
	await page.goto(opened.data.url);
	await showGraph(page, "research_js");
	await page.getByTestId("tool-tab-calls").click();

	const running = spawn(
		"bun",
		[
			entry,
			"run",
			"research_js",
			"--input",
			"@example",
			"--ok",
			"the stand-in costs nothing",
		],
		{
			cwd: scratch,
			windowsHide: true,
			env: environment,
			stdio: "ignore",
		},
	);
	const ended = new Promise((done) => running.on("exit", done));
	// The graph's first run shows as it comes; the tool stays the one the person picked.
	const firstCall = page.locator('[data-testid="call-row"][data-call="0001"]');
	await expect(firstCall).toHaveAttribute("data-state", "answering", {
		timeout: 20_000,
	});
	await expect(firstCall).toHaveAttribute("data-state", "ended", {
		timeout: 20_000,
	});
	await ended;
	await expect(
		page.locator('[data-testid="call-row"][data-kind="model"]'),
	).toHaveCount(4, {
		timeout: 10_000,
	});

	await page.locator('[data-testid="call-row"][data-call="0002"]').click();
	await expect(page.getByTestId("call-view")).toBeVisible();
	await expect(page.getByTestId("address-bar")).toContainText(
		/research_js\/[^/]+\/0002/,
	);

	// the pane's width: it rests where the line is let go; the arrows move it a little; dragged far, it hides the list
	await page.setViewportSize({ width: 1440, height: 800 });
	const pane = page.getByTestId("inspector");
	const line = page.getByTestId("side-line");
	const share = () =>
		pane.evaluate((side) =>
			Math.round(
				(side.clientWidth / (side.parentElement as Element).clientWidth) * 100,
			),
		);
	const rows = page.getByTestId("call-row").first();
	expect(await share()).toBe(44);
	const grip = await line.boundingBox();
	if (!grip) throw new Error("the pane has no line to move");
	await page.mouse.move(grip.x + 5, 400);
	await page.mouse.down();
	await page.mouse.move(grip.x - 100, 400, { steps: 4 });
	await page.mouse.up();
	const chosen = await share();
	expect(
		Math.abs(((await line.boundingBox())?.x ?? 0) - (grip.x - 105)),
	).toBeLessThan(3);
	expect(chosen).toBeGreaterThan(44);
	await line.press("ArrowLeft");
	expect(await share()).toBe(chosen + 2);
	await line.press("ArrowRight");
	const held = await line.boundingBox();
	await page.mouse.move((held?.x ?? 0) + 5, 400);
	await page.mouse.down();
	await page.mouse.move(260, 400, { steps: 4 });
	await page.mouse.up();
	expect(await share()).toBeGreaterThan(98);
	await expect(rows).toBeHidden();
	await line.press("Escape");
	await expect(pane).toHaveCount(0);
	await expect(rows).toBeVisible();
	// the width chosen holds for the next one opened, and after a reload; the whole width does not
	await page.locator('[data-testid="call-row"][data-call="0003"]').click();
	expect(await share()).toBe(chosen);
	await page.reload();
	await page.locator('[data-testid="call-row"][data-call="0001"]').click();
	expect(await share()).toBe(chosen);
	// under the list there is no line to move
	await page.setViewportSize({ width: 900, height: 800 });
	await expect(pane).toBeVisible();
	await expect(line).toBeHidden();
});
