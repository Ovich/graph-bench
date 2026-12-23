import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

// A graph's runs read that fails says why and is read again on its own, never an endless "reading runs…": the list
// answers 500 twice, then the run comes without a live seq.
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");
const recordsEntry = resolve(import.meta.dirname, "../../gbench/src/records");
const gitEntry = resolve(import.meta.dirname, "../../gbench/src/lib/git");

test("a runs read that fails says so and retries until the run comes", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1536, height: 864 });
	const home = mkdtempSync(join(tmpdir(), "gbench-runs-read-"));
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
		let failures = 2;
		await page.route(/\/api\/runs\?graph=/, (route) =>
			failures-- > 0
				? route.fulfill({ status: 500, body: "records locked" })
				: route.continue(),
		);
		await page.goto(url);
		await expect(page.getByTestId("run-picker")).toContainText(
			"couldn't read runs: records locked · retrying",
		);
		await expect(page.getByTestId("run-picker-button")).toContainText(
			"seeded-3",
			{ timeout: 15_000 },
		);
		await expect(page.getByTestId("runs-read-failed")).toHaveCount(0);
	} finally {
		bun(entry, "--stop");
	}
});
