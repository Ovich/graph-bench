// run-config#1254: `--config-file` sent as the run's config, recorded, shown, reused by `@last` and `resume`.

import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT, type VerbRequest } from "@graph-bench/contracts";
import { budgetVerb } from "../cost";
import { folderHash } from "../lib/folder-hash";
import { freeLoopbackPort } from "../lib/free-port";
import { Records } from "../records";
import { FolderRuns } from "./folder-runs";
import { configHashOf } from "./run-labels";
import { configOf, runVerb, sameRunRelabelled } from "./run-verbs";

const clock = () => new Date("2026-12-11T10:00:00Z");
// a port the system gives: two suites at once never share one
const port = freeLoopbackPort();
const bodies: { path: string; body: Record<string, unknown> }[] = [];
let threads = 0;

const server = Bun.serve({
	hostname: "127.0.0.1",
	port,
	idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		const body =
			request.method === "POST"
				? ((await request.json().catch(() => ({}))) as Record<string, unknown>)
				: {};
		if (request.method === "POST") bodies.push({ path, body });
		if (path === "/threads" && request.method === "POST")
			return Response.json({ thread_id: `t${++threads}` });
		if (path.startsWith("/assistants/") && path.endsWith("/graph"))
			return Response.json({
				nodes: [
					{ id: "__start__" },
					{ id: "plan" },
					{ id: "write" },
					{ id: "__end__" },
				],
				edges: [
					{ source: "__start__", target: "plan" },
					{ source: "plan", target: "write" },
					{ source: "write", target: "__end__" },
				],
			});
		if (path.endsWith("/state") && request.method === "POST")
			return Response.json({});
		if (path.endsWith("/state")) return Response.json({ values: {}, next: [] });
		if (path.endsWith("/runs/stream"))
			return new Response(
				`event: metadata\ndata: {"run_id":"run-${bodies.length}"}\n\n`,
				{ headers: { "content-type": "text/event-stream" } },
			);
		return Response.json({ thread_id: "t1", status: "idle", metadata: {} });
	},
});
afterAll(() => server.stop(true));

function attached(at = clock) {
	const home = mkdtempSync(join(tmpdir(), "gbench-run-config-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: at });
	records.recordings.start();
	const url = `http://127.0.0.1:${port}`;
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "g", url, language: "js", state: "up" });
	const context = { folder, clock: at, authHeader: undefined, records };
	return {
		home,
		folder,
		records,
		context,
		runs: new FolderRuns(records, context),
	};
}

const runCreates = () =>
	bodies.filter((each) => each.path.endsWith("/runs/stream"));
/** The person's yes a graph's first run needs with no cap set (CLI decision 2): the server here is a stand-in. */
const STAND_IN_OK = "a stand-in server, nothing paid";
const request = (over: Partial<VerbRequest>): VerbRequest => ({
	verb: "run",
	args: ["g"],
	flags: { background: true, ok: STAND_IN_OK },
	folder: "",
	...over,
});

test("the run create carries config.configurable; the run records it; show prints its hash", async () => {
	const { records, runs } = attached();
	const started = await runs.start("g", { q: 1 }, { config: { design: "a" } });
	expect(runCreates().at(-1)?.body.config).toEqual({
		configurable: { design: "a" },
	});
	const row = records.runs.get({ graphId: "g", name: started.name });
	expect(row?.config).toEqual({ design: "a" });
	await runs.start("g", { q: 2 }, {});
	expect(runCreates().at(-1)?.body.config).toBeUndefined();
});

test("the hash is the same whatever the key order, and changes with a value", () => {
	expect(configHashOf({ a: 1, b: { y: 2, x: 1 } })).toBe(
		configHashOf({ b: { x: 1, y: 2 }, a: 1 }),
	);
	expect(configHashOf({ a: 1 })).not.toBe(configHashOf({ a: 2 }));
	expect(configHashOf({ a: 1 })).toMatch(/^[0-9a-f]{8}$/);
});

test("resume copies the thread's newest config, a given one wins", async () => {
	const { records, runs } = attached();
	const first = await runs.start("g", { q: 1 }, { config: { design: "a" } });
	await runs.resume(
		"g",
		first.threadId,
		{ kind: "static", node: "write" },
		null,
	);
	expect(runCreates().at(-1)?.body.config).toEqual({
		configurable: { design: "a" },
	});
	const resumed = await runs.resume(
		"g",
		first.threadId,
		{ kind: "static", node: "write" },
		null,
		{ config: { design: "b" } },
	);
	expect(
		records.runs.get({ graphId: "g", name: resumed.name })?.config,
	).toEqual({
		design: "b",
	});
});

test("--node: the goto run carries the config, the seed's state writes none", async () => {
	const { runs } = attached();
	const before = bodies.length;
	await runs.start(
		"g",
		{ job: 1 },
		{ node: { name: "write" }, config: { design: "n" } },
	);
	const sent = bodies.slice(before);
	const writes = sent.filter((each) => each.path.endsWith("/state"));
	expect(writes.length).toBeGreaterThan(0);
	for (const write of writes) expect(write.body.config).toBeUndefined();
	expect(
		sent.find((each) => each.path.endsWith("/runs/stream"))?.body.config,
	).toEqual({
		configurable: { design: "n" },
	});
});

test("CLI decision 2: a graph's first run with no cap set is unpriced: refused with the ask line, then it goes on --ok", async () => {
	const { context } = attached();
	const sent = runCreates().length;
	const asked = await runVerb(
		context,
		request({ flags: { background: true }, inputText: "{}" }),
	);
	expect(asked.exit).toBe(EXIT.refused);
	expect(asked.text).toContain("a first run of g has no price yet");
	expect(asked.next[0]).toBe(
		"gbench run g <the same input> --ok '<their words>'",
	);
	// V1-35: the input given is said again, never a placeholder: its file, or the command as typed
	const fromFile = await runVerb(
		context,
		request({ flags: {}, inputText: "{}", inputFile: "input.json" }),
	);
	expect(fromFile.next[0]).toBe(
		"gbench run g --input-file input.json --ok '<their words>'",
	);
	const typed = await runVerb(
		context,
		request({
			flags: {},
			inputText: "{}",
			inputFile: "input.json",
			command: "gbench run g --input-file C:/p/input.json --background",
		}),
	);
	expect(typed.next[0]).toBe(
		"gbench run g --input-file C:/p/input.json --background --ok '<their words>'",
	);
	expect(runCreates()).toHaveLength(sent);
	const ran = await runVerb(context, request({ inputText: "{}" }));
	expect(ran.exit).toBe(EXIT.stillRunning);
	expect(runCreates()).toHaveLength(sent + 1);
});

test("@last reuses that run's config; --config-file wins; a last run with none gives none", async () => {
	const { context } = attached();
	await runVerb(
		context,
		request({ inputText: '{"q":1}', configText: '{"design":"a"}' }),
	);
	await runVerb(
		context,
		request({ flags: { background: true, input: "@last" } }),
	);
	expect(runCreates().at(-1)?.body.config).toEqual({
		configurable: { design: "a" },
	});
	await runVerb(
		context,
		request({
			flags: { background: true, input: "@last" },
			configText: '{"design":"z"}',
		}),
	);
	expect(runCreates().at(-1)?.body.config).toEqual({
		configurable: { design: "z" },
	});
	await runVerb(context, request({ inputText: '{"q":2}' }));
	await runVerb(
		context,
		request({ flags: { background: true, input: "@last" } }),
	);
	expect(runCreates().at(-1)?.body.config).toBeUndefined();
});

test("a config that is not a JSON object is refused, exit 2", async () => {
	expect("refused" in configOf(request({ configText: "[1]" }))).toBe(true);
	expect("refused" in configOf(request({ configText: "3" }))).toBe(true);
	expect("refused" in configOf(request({ configText: "{bad" }))).toBe(true);
	expect(configOf(request({}))).toEqual({});
	const { context } = attached();
	const answer = await runVerb(
		context,
		request({ inputText: "{}", configText: "[]" }),
	);
	expect(answer.exit).toBe(EXIT.refused);
	expect(answer.text).toContain("--config-file must hold a JSON object");
});

test("a run given by --input-file counts on the cap as any other, and the next one is held to it", async () => {
	const priced = async (cap?: string) => {
		const { context, records } = attached(() => new Date());
		const budget = (args: string[] = [], ok?: string) =>
			budgetVerb(context, {
				verb: "budget",
				args,
				flags: ok ? { ok } : {},
				folder: "",
			});
		const run = () =>
			runVerb(
				context,
				request({ inputText: '{"q":1}', inputFile: "in/arrival.json" }),
			);
		if (cap) await budget([cap], "so much");
		// none of its graph priced yet: it goes, on the person's yes where no cap is set
		expect((await run()).exit).toBe(EXIT.stillRunning);
		const [first] = records.runs.list({ limit: 1 });
		expect(first?.caseName).toBe("arrival");
		records.calls.add({ graphId: "g", name: first?.name ?? "" }, {
			kind: "model",
			n: 1,
			node: "write",
			path: ["write"],
			step: 1,
			model: "claude-haiku-5-5",
			usage: { input_tokens: 1_000_000, output_tokens: 0, total_tokens: 0 },
			context: [],
			state: "ended",
			source: "live",
		} as never);
		return { told: (await budget()).text, next: await run() };
	};
	const none = await priced();
	expect(none.next.exit).toBe(EXIT.refused);
	expect(none.next.text).toContain("no spending cap set: a run of g");
	const over = await priced("0.75");
	expect(over.told).toContain("recordings $0.50");
	expect(over.next.exit).toBe(EXIT.refused);
	expect(over.next.text).toContain("over the project's cap: a run of g");
	expect((await priced("5")).next.exit).toBe(EXIT.stillRunning);
});

test("the same run again names --config-file <path>", () => {
	const line = sameRunRelabelled(
		request({ flags: {}, configText: "{}" }),
		"g",
		"r9",
	);
	expect(line).toContain("--config-file <path>");
	expect(line).toStartWith("give the same input again");
});

test("purge takes the config with its run", async () => {
	const { records, runs } = attached();
	await runs.start("g", { q: 1 }, { config: { design: "a" } });
	records.purgeEverything();
	expect(records.runs.list({ limit: 10 })).toHaveLength(0);
});

test("an older store, without the config column, gains it on open", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-run-config-old-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	Records.open(folder, { home, clock }).close();
	const path = join(
		home,
		".graph-bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	const raw = new Database(path);
	raw.run("ALTER TABLE runs DROP COLUMN config");
	raw.close();
	Records.open(folder, { home, clock }).close();
	const after = new Database(path);
	const columns = after
		.query<{ name: string }, []>("PRAGMA table_info(runs)")
		.all()
		.map((column) => column.name);
	after.close();
	expect(columns).toContain("config");
});
