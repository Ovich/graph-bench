// A bench of its own over runs made up in its records, in a project of its own under a scratch home: the reads the page
// makes are the bench's real ones. An app project: a repository with no langgraph.json, its graphs run by the app.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect } from "@playwright/test";

const source = (path: string) =>
	resolve(import.meta.dirname, "../../gbench/src", path);

/**
 * What a seed can call beside `records`: `addRun(graph, name, startedAt, more)`, and the moments it is given: `today(share)`
 * of the day until now, so a test at one past midnight has its runs today too, and `daysAgo(count, hour)`. */
const SEEDING = `const { Records } = await import(${JSON.stringify(source("records"))});
const { git } = await import(${JSON.stringify(source("lib/git"))});
if (!git(process.cwd(), "init", "-q").isDone) throw new Error("git init");
const midnight = new Date().setHours(0, 0, 0, 0);
const today = (share) => new Date(midnight + share * (Date.now() - midnight)).toISOString();
const daysAgo = (count, hour) => new Date(new Date(midnight - count * 86_400_000 + 7_200_000).setHours(hour, 0, 0, 0)).toISOString();
let clock = new Date();
const records = Records.open(process.cwd(), { clock: () => clock });
const graphs = new Set();
const addRun = (graphId, name, startedAt, { calls = 1, tools = 0, thread = "thread-" + name, status = "success", node, ...more } = {}) => {
	if (!graphs.has(graphId)) records.graphs.upsert({ graphId, url: "app:", language: "js", state: "up" });
	graphs.add(graphId);
	const run = { graphId, name };
	const isOver = status !== "running" && status !== "interrupted";
	const endedMs = calls * 1000 + 200;
	records.runs.create({ ...run, threadId: thread, runId: "lg-" + graphId + "-" + name, startedBy: "app", byBench: false,
		worktree: process.cwd(), commit: "", status: status === "interrupted" ? "running" : status, startedAt,
		...(isOver ? { endedAt: new Date(Date.parse(startedAt) + endedMs).toISOString() } : {}),
		...(status === "interrupted" ? { threadStatus: "interrupted", interrupt: { kind: "dynamic", node: "approve", payload: "Refund order 17?" } } : {}),
		input: { question: "Where is order " + name + "?" }, ...(status === "success" ? { values: { answer: "On its way." } } : {}), ...more });
	const step = (n) => node ?? ["classify", "retrieve", "draft", "check", "respond"][(n - 1) % 5];
	for (let n = 1; n <= calls; n++)
		records.calls.add(run, { kind: "model", n, node: step(n), path: [step(n)], step: n, model: "claude-haiku-5-5",
			context: [{ role: "user", parts: [{ type: "text", text: "question " + n + " of " + name }] }],
			response: [{ type: "text", text: "answer " + n }],
			usage: { input_tokens: 1200, output_tokens: 80 },
			sentMs: (n - 1) * 1000, firstContentMs: (n - 1) * 1000 + 300, endedMs: n * 1000, state: "ended", source: "live" });
	for (let n = 1; n <= tools; n++)
		records.calls.add(run, { kind: "tool", node: "tools", path: ["tools"], step: calls + n, name: "word_count", toolCallId: name + "-" + n,
			input: { text: "a b" }, output: "2", sentMs: calls * 1000 + n, endedMs: calls * 1000 + n + 100, state: "ended", source: "live" });
};
`;

export function recordedBench(prefix: string) {
	const home = mkdtempSync(join(tmpdir(), prefix));
	const project = join(home, "shop");
	mkdirSync(project);
	const bun = (...args: string[]) =>
		spawnSync("bun", args, {
			cwd: project,
			windowsHide: true,
			env: {
				...process.env,
				HOME: home,
				USERPROFILE: home,
				GBENCH_HOME: join(home, "bench"),
				GBENCH_NO_HUB: "1",
				GBENCH_NO_DISCOVER: "1",
			},
			encoding: "utf8",
			timeout: 45_000,
		});
	const gbench = (...args: string[]) => bun(source("main.ts"), ...args);
	return {
		gbench,
		/** Writes in the records, before the bench starts or while it runs. */
		seed(code: string) {
			const seeded = bun("-e", `${SEEDING}${code}\nrecords.close();`);
			expect(seeded.status, seeded.stderr).toBe(0);
		},
		/** Starts it; the page's plain address. */
		start: () =>
			(JSON.parse(gbench("--json").stdout) as { data: { url: string } }).data
				.url,
		stop: () => gbench("--stop"),
	};
}
