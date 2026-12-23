import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";

// A browser gives a site six connections, all its tabs together. Each tab held one for its live feed, so the sixth tab
// open on a bench never loaded. The tabs share one feed: any number of them load, and each hears a change.
const entry = resolve(import.meta.dirname, "../../gbench/src/main.ts");
const recordsEntry = resolve(import.meta.dirname, "../../gbench/src/records");
const gitEntry = resolve(import.meta.dirname, "../../gbench/src/lib/git");
const TABS = 8;

test("eight tabs of one browser on the page all load over one live feed, and each shows a run started since", async ({
	context,
}) => {
	const home = mkdtempSync(join(tmpdir(), "gbench-many-tabs-"));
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
	const addRun = (name: string) => {
		const added = bun(
			"-e",
			`const { Records } = await import(${JSON.stringify(recordsEntry)});
const { git } = await import(${JSON.stringify(gitEntry)});
if (!git(process.cwd(), "init", "-q").isDone) throw new Error("git init");
const records = Records.open(process.cwd(), { clock: () => new Date() });
records.graphs.upsert({ graphId: "application", url: "app:", language: "js", state: "up" });
const at = new Date().toISOString();
records.runs.create({ graphId: "application", name: ${JSON.stringify(name)}, threadId: "", runId: ${JSON.stringify(name)},
	startedBy: "app", byBench: false, worktree: process.cwd(), commit: "", status: "success", startedAt: at, endedAt: at });
records.close();`,
		);
		expect(added.status, added.stderr).toBe(0);
	};
	addRun("r1");
	try {
		const { url } = (
			JSON.parse(bun(entry, "--json").stdout) as { data: { url: string } }
		).data;
		let feeds = 0;
		context.on("request", (request) => {
			if (request.url().endsWith("/api/live")) feeds++;
		});
		const tabs: Page[] = [];
		for (let n = 0; n < TABS; n++) {
			const tab = await context.newPage();
			await tab.goto(`${url}#application`);
			await expect(tab.getByTestId("run-picker-button")).toContainText("r1");
			tabs.push(tab);
		}
		expect(feeds).toBe(1);

		// the tab reading the feed closes: another takes it over, and the change after reaches every tab left
		await tabs.shift()?.close();
		await expect.poll(() => feeds).toBe(2);
		addRun("r2");
		for (const tab of tabs) {
			await tab.getByTestId("run-picker-button").click();
			await expect(tab.getByTestId("run-picker")).toContainText("r2");
		}
	} finally {
		bun(entry, "--stop");
	}
});
