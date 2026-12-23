import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

// L-a, L-b, L-c: an app project whose app graph is recorded and not served now (an older watch marked it unreachable).
// An address kept from records since gone lands on the newest recorded run, said quietly at the bar, never "No graph
// attached yet"; an app run opens on Calls, even over a hash naming Graph; its details say why it has no Store tab.
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");
const recordsEntry = resolve(import.meta.dirname, "../../gbench/src/records");
const gitEntry = resolve(import.meta.dirname, "../../gbench/src/lib/git");

test("a gone address lands on the newest recorded run, an app run opens on Calls and says why it has no Store tab", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1536, height: 864 });
	const home = mkdtempSync(join(tmpdir(), "gbench-landing-"));
	const environment = {
		...process.env,
		HOME: home,
		USERPROFILE: home,
		GBENCH_HOME: join(home, "bench"),
		GBENCH_NO_HUB: "1",
		GBENCH_NO_DISCOVER: "1",
	};
	const bun = (...args: string[]) =>
		spawnSync("bun", args, {
			cwd: home,
			windowsHide: true,
			env: environment,
			encoding: "utf8",
			timeout: 45_000,
		});
	const seeded = bun(
		"-e",
		// an app project: a repository with no langgraph.json
		`const { Records } = await import(${JSON.stringify(recordsEntry)});
const { git } = await import(${JSON.stringify(gitEntry)});
if (!git(process.cwd(), "init", "-q").isDone) throw new Error("git init");
const records = Records.open(process.cwd(), { clock: () => new Date() });
records.graphs.upsert({ graphId: "profile_reading", url: "app:", language: "js", state: "cant-reach" });
for (const [name, at] of [["seeded-2", "2026-12-20T10:00:00.000Z"], ["seeded-3", "2026-12-21T10:00:00.000Z"]])
	records.runs.create({ graphId: "profile_reading", name, threadId: "", runId: name, startedBy: "seeded", byBench: false,
		worktree: process.cwd(), commit: "", status: "success", startedAt: at, endedAt: at });
records.close();`,
	);
	expect(seeded.status, seeded.stderr).toBe(0);
	try {
		const { url } = (
			JSON.parse(bun(entry, "--json").stdout) as { data: { url: string } }
		).data;
		// L-a: a link to a graph and run the records no longer hold
		await page.goto(`${url}#intake/seeded-old`);
		await expect(page.getByTestId("graph-name")).toHaveText("profile_reading");
		await expect(page.getByTestId("empty-state")).toHaveCount(0);
		await expect(page.getByTestId("run-picker-button")).toContainText(
			"seeded-3",
		);
		await expect(page.getByTestId("address-problem")).toContainText(
			"intake/seeded-old",
		);
		await expect(page.getByTestId("address-problem")).toContainText(
			"the newest run shown",
		);
		// L-b: an app run opens on Calls
		await expect(page.getByTestId("tool-tab-calls")).toHaveAttribute(
			"aria-selected",
			"true",
		);
		// L-c: no Store tab, and its details say why
		await expect(page.getByTestId("tool-tab-store")).toHaveCount(0);
		await page.getByTestId("run-details-button").click();
		await expect(page.getByTestId("run-store")).toContainText(
			"no store call in this run",
		);

		// L-b: a hash the page wrote naming Graph for the app graph opens on Calls all the same
		const place = JSON.stringify({
			address: { graphId: "profile_reading" },
			tool: "graph",
		});
		await page.goto(`${url}#${encodeURIComponent(place)}`);
		await page.reload();
		await expect(page.getByTestId("graph-name")).toHaveText("profile_reading");
		await expect(page.getByTestId("tool-tab-calls")).toHaveAttribute(
			"aria-selected",
			"true",
		);
	} finally {
		bun(entry, "--stop");
	}
});
