import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { seededExperiment } from "./seeded-experiment";

// A version judged in two waves (four cases three times, then all six four times): a band before each wave's pairs, a
// segment a wave in the bars, which brings its band up; the original against itself, the noise band, in the interval
// graph; nothing goes sideways. The instance runs under a scratch HOME, its records seeded before it starts.
const root = resolve(import.meta.dirname, "../../..");
const entry = join(root, "apps/gbench/src/main.ts");

const inTwoWaves = seededExperiment
	.replace(
		'taskId: "t-" + name,',
		'taskId: "t-" + name, thread: "talk-" + name,',
	)
	.replace(
		"waves: [{ at, cases, replays: 4 }]",
		"waves: [{ at, cases: cases.slice(0, 4), replays: 3 }, { at, cases, replays: 4 }]",
	)
	.replace(
		"Compare.readJudgesNow(records);",
		`const itself = Compare.drawn({ records }, judgedOf(records, experiment), { a: "original", b: "original" });
for (const { path, answers } of itself.setup.files) {
	const pairs = [...new Set(readFileSync(path, "utf8").match(/\\bp-[0-9a-f]{8}\\b/g))];
	writeFileSync(answers, pairs.map((pair, n) => JSON.stringify({ pair, read: "whole", why: "as plain", pick: n % 3 ? "A" : "B" })).join("\\n"));
}
Compare.readJudgesNow(records);`,
	);

test("two waves: a band each, a segment each that brings it up, the noise band in the graph", async ({
	page,
}) => {
	const home = mkdtempSync(join(tmpdir(), "gbench-waves-"));
	const project = join(home, "project");
	mkdirSync(project);
	const environment = {
		...process.env,
		HOME: home,
		USERPROFILE: home,
		GBENCH_HOME: join(home, "bench-home"),
		GBENCH_NO_HUB: "1",
		GBENCH_NO_DISCOVER: "1",
	};
	const ran = (...args: string[]) =>
		spawnSync("bun", args, {
			cwd: project,
			windowsHide: true,
			env: environment,
			encoding: "utf8",
			timeout: 45_000,
		});
	const seeded = ran(
		"-e",
		`const { Records } = await import(${JSON.stringify(join(root, "apps/gbench/src/records"))});
const records = Records.open(process.cwd(), { clock: () => new Date() });
${inTwoWaves}
records.close();`,
	);
	expect(seeded.status, seeded.stderr).toBe(0);
	try {
		const opened = JSON.parse(ran(entry, "--json").stdout) as {
			data: { url: string };
		};
		await page.setViewportSize({ width: 1536, height: 730 });
		await page.goto(opened.data.url);
		await page.getByTestId("experiments-entry").click();
		await page.getByTestId("experiment-line-1").click();
		const bands = page.locator('[data-component="WaveBand"]');
		await expect(bands).toHaveText(["Wave 2", "Wave 1"]);
		// four cases three times, then once more each, beside two new ones
		await expect(bands.last()).toHaveAttribute("title", "4 cases, 12 pairs");
		await expect(bands.first()).toHaveAttribute("title", "6 cases, 12 pairs");
		await expect(page.locator(".xp-case")).toHaveCount(10);
		const segments = page.locator('[data-component="WaveSegments"]').last();
		await expect(segments.getByRole("button")).toHaveCount(2);
		await segments.getByRole("button", { name: /^Wave 1 · / }).click();
		await expect(bands.last()).toBeFocused();
		await expect(bands.last()).toBeInViewport();
		await expect(page.locator(".stage-steps > .open")).toHaveCount(0);
		const noise = page
			.getByTestId("panel-version")
			.locator('.interval-graph [data-component="NoiseBand"]');
		await expect(noise.first()).toBeVisible();
		await page
			.getByTestId("panel-version")
			.locator(".interval-graph")
			.first()
			.hover();
		await expect(page.locator('[data-component="IntervalTip"]')).toContainText(
			/noise band.+Between the two marks: how far the original moves against itself/,
		);
		expect(
			await page
				.getByTestId("panel-version")
				.evaluate((panel) => panel.scrollWidth - panel.clientWidth),
		).toBeLessThanOrEqual(1);
	} finally {
		ran(entry, "--stop");
	}
});
