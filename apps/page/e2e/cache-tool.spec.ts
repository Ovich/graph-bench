import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { needsExampleGraph, showGraph } from "./example-graph";

// The Cache tool on research_js (cost-cache#D20, US3): a cold topic writes, its second `think` a parallel double write;
// the same topic again reads on its calls, and a row opens the call view.
// Needs research_js served against the examples' stand-in with its cache (STUB_FIRST_MS=3000): GBENCH_EXAMPLE_JS.
const url = process.env.GBENCH_EXAMPLE_JS;
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");

let stopBench: (() => void) | undefined;
test.afterEach(() => {
	stopBench?.();
	stopBench = undefined;
});
test("research_js run twice: the first names its double write, the second's calls read", async ({
	page,
}) => {
	test.setTimeout(110_000);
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
			timeout: 45_000,
		});
		return { exit: ran.status, out: ran.stdout };
	};
	// A topic of its own, so the stand-in's cache is cold for the first run.
	const input = JSON.stringify({ topic: `cache-tool e2e ${Date.now()}` });
	// stopped after the test, a timed-out one too: its own body is abandoned there
	stopBench = () => gbench("--stop");
	expect(gbench("attach", url as string).exit).toBe(0);
	expect(gbench("record", "on", "--ok", "yes").exit).toBe(0);
	// a run like one whose price is known is paid: nothing more is sent before a budget is set
	expect(gbench("budget", "1", "--ok", "the stand-in costs nothing").exit).toBe(
		0,
	);
	const opened = JSON.parse(gbench("--json").out) as {
		data: { url: string };
	};
	await page.goto(opened.data.url);
	await showGraph(page, "research_js");
	await page.getByTestId("tool-tab-cache").click();

	expect(gbench("run", "research_js", "--input", input).exit).toBe(0);
	await expect(page.getByTestId("cache-call")).toHaveCount(4, {
		timeout: 15_000,
	});
	await expect(
		page.locator(
			'[data-testid="cache-call"][data-outcome="double write"] .remark',
		),
	).toContainText("double write with");
	await expect(
		page.locator('[data-testid="cache-call"][data-outcome="double write"]'),
	).toHaveCount(1);

	// the second run joins the list; the one being read stays, until the person goes to the newest act
	expect(gbench("run", "research_js", "--input", input).exit).toBe(0);
	await page.waitForTimeout(3_000);
	await expect(
		page.locator('[data-testid="cache-call"][data-outcome="double write"]'),
	).toHaveCount(1);
	await page.keyboard.press("n");
	await expect(
		page.locator('[data-testid="cache-call"][data-outcome="read"]'),
	).toHaveCount(4, { timeout: 15_000 });
	await expect(page.getByTestId("cache-read")).not.toHaveText("0%");

	// A row opens its call in the pane beside the list.
	const row = (number: string) =>
		page.locator(`[data-testid="cache-call"][data-call="${number}"]`);
	await row("0001").click();
	await expect(row("0001")).toHaveAttribute("aria-expanded", "true");
	await expect(page.getByTestId("inspector")).toBeVisible();
	await expect(page.getByTestId("call-view")).toBeVisible();

	// By the keyboard (one-design#D1): with a call open, the arrows open the one before or after it, Escape closes it.
	await row("0001").focus();
	await page.keyboard.press("ArrowDown");
	await expect(row("0002")).toBeFocused();
	await expect(row("0002")).toHaveAttribute("aria-expanded", "true");
	await page.keyboard.press("ArrowUp");
	await expect(row("0001")).toBeFocused();
	await expect(row("0001")).toHaveAttribute("aria-expanded", "true");
	await page.keyboard.press("Escape");
	await expect(row("0001")).toHaveAttribute("aria-expanded", "false");
});
