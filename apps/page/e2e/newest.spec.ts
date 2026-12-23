import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

// G-1, G-3, G-6, G-7: the client's turn, made up. The agent's last act named a seeded run hours ago; the app's own runs
// came since (they write no Activity), one still running, and an older run left "running". A fresh page (the hub's link
// opens the page's plain address), `n`, and a graph opened with no run each land on the true newest; the foot says the
// turn's runs in time.
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");
const recordsEntry = resolve(import.meta.dirname, "../../gbench/src/records");
const gitEntry = resolve(import.meta.dirname, "../../gbench/src/lib/git");

test("a fresh page, n and a graph opened with no run land on the run started last, never the agent's old act", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1536, height: 864 });
	const home = mkdtempSync(join(tmpdir(), "gbench-newest-"));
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
		// an app project: a repository with no langgraph.json; minutes before now, so the instance's own rows come after
		`const { Records } = await import(${JSON.stringify(recordsEntry)});
const { git } = await import(${JSON.stringify(gitEntry)});
if (!git(process.cwd(), "init", "-q").isDone) throw new Error("git init");
const ago = (minutes) => new Date(Date.now() - minutes * 60_000);
let clock = ago(600);
const records = Records.open(process.cwd(), { clock: () => clock });
for (const graphId of ["intake", "application", "profile_reading"])
	records.graphs.upsert({ graphId, url: "app:", language: "js", state: "up" });
const run = (graphId, name, minutes, startedBy = "app", status = "success") =>
	records.runs.create({ graphId, name, threadId: "", runId: graphId + "-" + name, startedBy, byBench: false,
		worktree: process.cwd(), commit: "", status, startedAt: ago(minutes).toISOString(),
		...(status === "running" ? {} : { endedAt: ago(minutes - 1).toISOString() }) });
run("intake", "seeded-it-en-v1-ai", 600, "seeded");
records.activity.add({ kind: "verb", act: true, graphId: "intake", run: "seeded-it-en-v1-ai",
	command: "gbench seeded intake --label seeded-it-en-v1-ai", text: "seeded" });
run("profile_reading", "r156", 100, "app", "running");
run("application", "r398", 30);
run("application", "r399", 20, "app", "running");
run("intake", "r30", 10);
records.close();`,
	);
	expect(seeded.status, seeded.stderr).toBe(0);
	try {
		const { url } = (
			JSON.parse(bun(entry, "--json").stdout) as { data: { url: string } }
		).data;
		const picked = page.getByTestId("run-picker-button");
		// G-1: the page's plain address, as the hub opens it
		await page.goto(url);
		await expect(page.getByTestId("graph-name")).toHaveText("intake");
		await expect(picked).toContainText("r30");
		// G-7: the foot says the turn's runs, in time after the old act (the bench's own start rows come later still)
		await page.getByTestId("activity-toggle").click();
		const said = page.getByTestId("activity-rows");
		await expect(said).toContainText("intake/r30 ran in the app");
		const text = (await said.textContent()) ?? "";
		expect(text.indexOf("seeded")).toBeLessThan(
			text.indexOf("application/r398"),
		);
		expect(text.indexOf("application/r398")).toBeLessThan(
			text.indexOf("intake/r30 ran in the app"),
		);
		await page.getByTestId("activity-toggle").click();

		// G-3: the graph opened with no run, from one of its older runs, while a newer one runs
		await page.goto(`${url}#application/r398`);
		await expect(picked).toContainText("r398");
		await page.goto(`${url}#application`);
		await expect(picked).toContainText("r399");

		// G-6: n, from anywhere, is the run started last
		await page.locator("body").click({ position: { x: 5, y: 5 } });
		await page.keyboard.press("n");
		await expect(page.getByTestId("graph-name")).toHaveText("intake");
		await expect(picked).toContainText("r30");
	} finally {
		bun(entry, "--stop");
	}
});
