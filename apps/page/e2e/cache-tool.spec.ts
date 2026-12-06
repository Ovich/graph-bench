import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

// The Cache tool on research_js (cost-cache#D20, US3): a cold topic writes, its second `think` a parallel double write;
// the same topic again reads on its calls, and a row opens the call view.
// Needs research_js served against the examples' stand-in with its cache (STUB_FIRST_MS=3000): GBENCH_EXAMPLE_JS.
const url = process.env.GBENCH_EXAMPLE_JS;
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");

test("research_js run twice: the first names its double write, the second's calls read", async ({
	page,
}) => {
	test.skip(!url, "research_js is not served: set GBENCH_EXAMPLE_JS");
	test.setTimeout(110_000);
	const scratch = mkdtempSync(join(tmpdir(), "gbench-e2e-"));
	const environment = { ...process.env, HOME: scratch, USERPROFILE: scratch };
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
	try {
		expect(gbench("attach", url as string).exit).toBe(0);
		const opened = JSON.parse(gbench("--json").out) as {
			data: { link: string };
		};
		await page.goto(opened.data.link);
		await page.getByTestId("sidebar-graph-research_js").click();
		await page.getByTestId("tool-tab-cache").click();
		// The clicks paused the page, which stays on the run it shows (V4-1); `f` follows the bench's runs.
		await page.keyboard.press("f");

		expect(gbench("run", "research_js", "--input", input).exit).toBe(0);
		await expect(page.getByTestId("cache-call")).toHaveCount(4, {
			timeout: 15_000,
		});
		await expect(page.getByTestId("double-write")).toContainText(
			"tokens written twice",
		);
		await expect(
			page.locator('[data-testid="cache-call"][data-outcome="double write"]'),
		).toHaveCount(1);

		expect(gbench("run", "research_js", "--input", input).exit).toBe(0);
		await expect(
			page.locator('[data-testid="cache-call"][data-outcome="read"]'),
		).toHaveCount(4, { timeout: 15_000 });
		await expect(page.getByTestId("double-write")).toHaveCount(0);
		await expect(page.getByTestId("cache-share")).not.toHaveText("0%");

		// A row opens its data in the json-viewer; "call ›" opens the call itself under it.
		const row = (number: string) =>
			page.locator(`[data-testid="cache-call"][data-call="${number}"]`);
		await row("0001").click();
		await expect(row("0001")).toHaveAttribute("aria-expanded", "true");
		await row("0001").getByRole("button", { name: "call ›" }).click();
		await expect(page.getByTestId("call-view")).toBeVisible();

		// By the keyboard (one-design#D1): the arrows move over the rows, Enter opens one, Escape closes it.
		await row("0001").focus();
		await page.keyboard.press("ArrowDown");
		await expect(row("0002")).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(row("0002")).toHaveAttribute("aria-expanded", "true");
		await page.keyboard.press("ArrowUp");
		await expect(row("0001")).toBeFocused();
	} finally {
		gbench("--stop");
	}
});
