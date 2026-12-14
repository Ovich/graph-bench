import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

// The Calls tool on research_js (calls#D21, US3): a call seen answering, then ended; one opened, the address set.
// Needs research_js served against the examples' stand-in, slowed (STUB_FIRST_MS=800): GBENCH_EXAMPLE_JS.
const url = process.env.GBENCH_EXAMPLE_JS;
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");

test("research_js: a call appears answering, fills when it ends, and opens at its address", async ({
	page,
}) => {
	test.skip(!url, "research_js is not served: set GBENCH_EXAMPLE_JS");
	test.setTimeout(90_000);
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
	try {
		expect(gbench("attach", url as string).exit).toBe(0);
		// recording is off by default (recording#D1): the run is kept only once it is on
		expect(gbench("record", "on").exit).toBe(0);
		const opened = JSON.parse(gbench("--json").out) as {
			data: { url: string };
		};
		await page.goto(opened.data.url);
		await page.getByTestId("sidebar-graph-research_js").click();
		await page.getByTestId("tool-tab-calls").click();

		const running = spawn(
			"bun",
			[entry, "run", "research_js", "--input", "@example"],
			{
				cwd: scratch,
				windowsHide: true,
				env: environment,
				stdio: "ignore",
			},
		);
		const ended = new Promise((done) => running.on("exit", done));
		// The graph's first run shows as it comes; the tool stays the one the person picked.
		const firstCall = page.locator(
			'[data-testid="call-row"][data-call="0001"]',
		);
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
	} finally {
		gbench("--stop");
	}
});
