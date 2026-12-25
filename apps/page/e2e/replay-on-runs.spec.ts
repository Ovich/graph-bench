// A replay opened from its pair: the Runs page on it alone, each view of it, and back to the experiment.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { seededExperiment } from "./seeded-experiment";

const root = resolve(import.meta.dirname, "../../..");
const entry = join(root, "apps/gbench/src/main.ts");
const VIEWS = ["client", "state", "graph", "cost", "cache", "store", "calls"];

test("`run` on a pair opens that replay in the Runs page, alone; Back, its path and the menu lead away from it", async ({
	page,
}) => {
	test.setTimeout(60_000);
	const home = mkdtempSync(join(tmpdir(), "gbench-replay-"));
	const project = join(home, "project");
	mkdirSync(project);
	const ran = (...args: string[]) =>
		spawnSync("bun", args, {
			cwd: project,
			windowsHide: true,
			env: {
				...process.env,
				HOME: home,
				USERPROFILE: home,
				GBENCH_HOME: join(home, "bench-home"),
				GBENCH_NO_HUB: "1",
				GBENCH_NO_DISCOVER: "1",
			},
			encoding: "utf8",
			timeout: 45_000,
		});
	const seeded = ran(
		"-e",
		`const { Records } = await import(${JSON.stringify(join(root, "apps/gbench/src/records"))});
const records = Records.open(process.cwd(), { clock: () => new Date() });
${seededExperiment}
records.close();`,
	);
	expect(seeded.status, seeded.stderr).toBe(0);
	page.setDefaultTimeout(8_000);
	try {
		const { url } = (
			JSON.parse(ran(entry, "--json").stdout) as { data: { url: string } }
		).data;
		await page.goto(`${url}#exp:1/compare:1/p1`);
		const path = page.getByTestId("replay-path");
		for (const [at, version] of ["original", "v1"].entries()) {
			await page.getByTestId("sample-run-link").nth(at).click();
			await expect(path).toContainText(`exp:1 › ${version} › c`);
			// a person can read the address
			await expect(page).toHaveURL(
				new RegExp(`#agent_js/exp:1~c\\d~${version}~\\d\\?tool=`),
			);
			await expect(page.locator(".hd")).toContainText("1 run");
			// the time and the graphs are no question of one replay
			await expect(page.getByTestId("time-range")).toHaveCount(0);
			await page.goBack();
			await expect(page).toHaveURL(/#exp:1\/compare:1\/p1$/);
		}
		await page.getByTestId("sample-run-link").nth(1).click();
		for (const view of VIEWS) {
			await page.getByTestId(`tool-tab-${view}`).click();
			await expect(page.getByTestId(`tool-tab-${view}`)).toHaveAttribute(
				"aria-selected",
				"true",
			);
			await expect(page.locator(".hd")).toContainText("1 run");
			if (process.env.GBENCH_PICTURES)
				await page.screenshot({
					path: join(process.env.GBENCH_PICTURES, `replay-${view}.png`),
				});
		}
		// a reload stays on it
		await page.reload();
		await expect(path).toContainText("exp:1 › v1 › c");
		await path.getByRole("button", { name: "v1" }).click();
		await expect(page).toHaveURL(/#exp:1\/v1$/);
		// an address kept from before leads to it too; the menu's Runs is every run again
		await page.goto("about:blank");
		await page.goto(`${url}#exp:1/c1/v1/2`);
		await expect(path).toContainText("c1 · replay 2");
		await page.getByTestId("runs-entry").click();
		await expect(path).toHaveCount(0);
		await expect(page.getByTestId("time-range")).toBeVisible();
		await page.goto("about:blank");
		await page.goto(`${url}#exp:1/c1/v9/1`);
		await expect(page.getByTestId("replay-gone")).toBeVisible();
	} finally {
		ran(entry, "--stop");
	}
});
