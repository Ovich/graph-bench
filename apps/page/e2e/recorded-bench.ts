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
 * What a seed can call beside `records`: `addRun(graph, name, startedAt, more)`, `addEvents(address, events)`,
 * `addSteps(address, startedAt, given, steps)`, `addEntry(address, startedAt, more)`, and the moments it is given: `today(share)`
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
/** The steps of a run whose state was kept: each { node, writes } on what the one before it left; first what it was given. */
const addSteps = (address, startedAt, given, steps) => {
	const run = refOf(address);
	const createdAt = (n) => new Date(Date.parse(startedAt) + n * 500).toISOString();
	let values = {};
	const all = [{ node: "__start__", writes: given }, ...steps];
	all.forEach(({ node, writes }, n) => {
		const taskId = address + "-task-" + n;
		values = { ...values, ...writes };
		if (n > 0) records.tasks.add(run, { namespace: "", node, taskId, step: n, startedAt: createdAt(n) });
		if (n > 0) records.state.setTaskResult(run, { taskId, namespace: "", node, step: n, result: writes });
		records.state.addCheckpoint(run, { namespace: "", checkpointId: address + "-c" + n, ...(n > 0 ? { parentId: address + "-c" + (n - 1) } : {}),
			step: n, source: n === 0 ? "input" : "loop", next: all[n + 1] ? [all[n + 1].node] : [], values, createdAt: createdAt(n) });
	});
};
const runIdOf = (address) => "lg-" + address.replace("/", "-");
const refOf = (address) => ({ graphId: address.split("/")[0], name: address.split("/")[1] });
/** The events its user's side received: each { at (ms), kind, node, step, ...payload }; a state write with writes: [channel]. */
const addEvents = (address, events) => events.forEach(({ at, node = "respond", step = 1, writes = [], ...value }, n) => {
	const run = refOf(address);
	records.state.addCustomEvent(run, { namespace: "", step, value });
	records.calls.add(run, { kind: "custom", node, path: [node], step, sentMs: at, state: "ended", source: "live" });
	records.state.setTaskResult(run, { taskId: address + "-" + n, namespace: "", node, step, result: Object.fromEntries(writes.map((channel) => [channel, "new"])) });
});
/** What the hook keeps of a run: the run that called it, and its store operations, on a store that held these items. */
const addEntry = (address, startedAt, { parent, held = [], ops = [] } = {}) => {
	const entry = runIdOf(address);
	const root = parent ? runIdOf(parent) : entry;
	const t = Date.parse(startedAt);
	const line = { t, pid: 5, entry, root_run_id: root };
	records.entries.add({ ...line, type: "invoke", graph: refOf(address).graphId, input: { question: "Where is order " + refOf(address).name + "?" }, configurable: {}, ...(parent ? { parentEntry: root } : {}) });
	for (const [namespace, items] of Map.groupBy(held, (item) => JSON.stringify(item.namespace))) {
		const hashes = items.map((item) => namespace + item.key + JSON.stringify(item.value));
		items.forEach((item, n) => records.entries.addItem({ ...line, type: "item", hash: hashes[n], ...item }));
		records.entries.addSnapshot({ ...line, type: "snapshot", namespace: JSON.parse(namespace), items: hashes });
	}
	ops.forEach((op, n) => records.entries.addStoreCall({ ...line, type: "store", node: "save", step: 1, seq: n + 1, ...op, t: t + (n + 1) * 100 }));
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
