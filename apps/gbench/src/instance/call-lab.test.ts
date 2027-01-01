// The call lab the page draws (call-lab#D1–#D7): a replay's call opened, one lab beside another, the columns in each
// case, the copy from every kind of block, a Run of each column, each stop, and the app's key held nowhere.
import { afterAll, expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LabColumn, LabPage } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { callLines, tagsOf } from "../calls/capture-fixture-files";
import { setDailyBudget } from "../cost/daily-budget";
import { labVerb } from "../lab";
import { appKeyOf } from "../lab/app-key";
import { noKeyText } from "../lab/reading/run-key";
import { freeLoopbackPort } from "../lib/free-port";
import { Records } from "../records";
import { setupOf } from "../records/recorded-fixture";
import { serveBench } from "./served-bench.fixture";

const KEY = "sk-fake-app-key-0123456789";

/** A stand-in for Anthropic: each send's key, path and body kept; `refuses` answers with an error quoting the key. */
const sent: { key: string | null; body: Record<string, unknown> }[] = [];
let held: Promise<void> = Promise.resolve();
let refuses = false;
const api = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	async fetch(request) {
		const key = request.headers.get("x-api-key");
		sent.push({ key, body: (await request.json()) as never });
		await held;
		if (refuses)
			return Response.json(
				{ type: "error", error: { type: "bad", message: `no such ${key}` } },
				{ status: 400 },
			);
		const events = [
			{ type: "message_start", message: { usage: { input_tokens: 5 } } },
			{
				type: "content_block_start",
				index: 0,
				content_block: { type: "text" },
			},
			{
				type: "content_block_delta",
				index: 0,
				delta: { type: "text_delta", text: "four words" },
			},
			{ type: "content_block_stop", index: 0 },
			{ type: "message_delta", delta: {}, usage: { output_tokens: 2 } },
			{ type: "message_stop" },
		];
		return new Response(
			events.map((each) => `data: ${JSON.stringify(each)}\n\n`).join(""),
		);
	},
});

const home = mkdtempSync(join(tmpdir(), "gbench-call-lab-"));
const folder = join(home, "project");
mkdirSync(folder);
writeFileSync(join(folder, "langgraph.json"), '{"graphs":{},"env":".env"}');
const envFile = join(folder, ".env");
const envWith = (key: string) =>
	writeFileSync(
		envFile,
		`# the app's\nANTHROPIC_API_KEY=${key}\nANTHROPIC_BASE_URL="${api.url.href.replace(/\/$/, "")}"\n`,
	);
envWith(KEY);

const clock = () => new Date();
const records = Records.open(folder, { home, clock });
const context = { folder, clock, authHeader: undefined, records };
const port = freeLoopbackPort();
const server = await serveBench({
	folder,
	pagePort: port,
	secret: "s",
	verbContext: context,
	onStopAsked: () => {},
});
afterAll(async () => {
	await server.stop();
	api.stop(true);
	records.close();
});

const REQUEST = {
	model: "claude-haiku-5-5",
	max_tokens: 64,
	cache_control: { type: "ephemeral", ttl: "1h" },
	tools: [
		{ name: "count", input_schema: { type: "object" } },
		{ name: "ask", input_schema: { type: "object" } },
	],
	system: [{ type: "text", text: "You count words." }],
	output_config: {
		effort: "low",
		format: { type: "json_schema", schema: { type: "object" } },
	},
	messages: [
		{ role: "user", content: "How many?" },
		{
			role: "assistant",
			content: [{ type: "tool_use", id: "t1", name: "count", input: {} }],
		},
		{
			role: "user",
			content: [{ type: "tool_result", tool_use_id: "t1", content: "3" }],
		},
	],
};

async function lab(args: string[], flags: Record<string, string | boolean>) {
	return labVerb(context, {
		verb: "lab",
		args,
		flags,
		folder,
		...(flags["from-request"] ? { inputText: JSON.stringify(REQUEST) } : {}),
	});
}

const made = async (name: string) =>
	expect((await lab([], { "from-request": "r.json", as: name })).exit).toBe(0);

const labFolder = (name: string) =>
	join(records.project.recordsFolder, "labs", name);

const url = (path: string) => `http://127.0.0.1:${port}/api/labs${path}`;

const pageOf = async (name: string) =>
	(await (await fetch(url(`/${name}`))).json()) as LabPage;

const columnsOf = async (name: string) => (await pageOf(name)).columns;

const run = async (name: string, of: string, n: number) => {
	const response = await fetch(url(`/${name}/run`), {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ of, n }),
	});
	const text = await response.text();
	const isAnswer = response.status === 200 || response.status === 409;
	return { status: response.status, body: isAnswer ? JSON.parse(text) : text };
};

/** Reads the lab until no answer of it is still under way. */
async function settled(name: string): Promise<LabColumn[]> {
	for (let at = 0; at < 500; at++) {
		const columns = await columnsOf(name);
		if (
			columns.every((column) =>
				column.answers.every((each) => each.status !== "sending"),
			)
		)
			return columns;
		await Bun.sleep(20);
	}
	throw new Error(`${name}'s samples did not end within 10 s`);
}

const namesOf = (column: LabColumn | undefined) =>
	column?.answers.map((each) => each.name);

test("a replay's call opens a lab: its request the records', its answer read live, its sends compared with none", async () => {
	const experiment = records.experiments.add("count?", setupOf());
	const sample = {
		caseName: "c1",
		version: "original",
		commit: "abc",
		nodes: [],
		sources: {},
		cost: 0,
		cache: { read: 0, write: 0 },
		ms: 1,
	};
	const call = {
		node: "think",
		step: "think",
		usage: { output: 7 },
		cost: 0.001,
		cache: { read: 0, write: 0 },
	};
	const id = `exp:${experiment.n}/c1/original/1`;
	records.samples.add({
		...sample,
		id,
		calls: [
			{
				...call,
				request: REQUEST,
				response: {
					role: "assistant",
					parts: [{ type: "tool_use", name: "count", input: { a: 1 } }],
				},
			},
			{ ...call, request: [{ role: "user", parts: [] }] },
		],
	});
	const address = `exp:${experiment.n}/original/c1/1`;

	const opened = await lab([`${address}/1`], { as: "replayed" });
	expect(opened.exit).toBe(0);
	const [column] = await columnsOf("replayed");
	expect(column).toMatchObject({
		of: "recorded",
		node: "think",
		address: `${address}/1`,
		href: `#exp:${experiment.n}/c1/original/1`,
		isEdited: false,
	});
	expect(column?.answers).toEqual([
		{
			name: "recorded in the replay",
			status: "answered",
			parts: [{ type: "tool_use", name: "count", input: { a: 1 } }],
			cost: 0.001,
			tokensOut: 7,
		},
	]);
	expect(column?.note).toBeUndefined();

	const bare = await lab([`${experiment.n}/original/c1/1/1`], { as: "no" });
	expect(bare.exit).toBe(2);
	expect(bare.text).toContain("exp:<n>/<version>/<case>/<replay>/<call>");
	const decoded = await lab([`${address}/2`], { as: "no" });
	expect(decoded.exit).toBe(2);
	expect(decoded.text).toContain("not captured");

	await run("replayed", "recorded", 1);
	await settled("replayed");
	expect(records.variants.get("replayed")?.match).toEqual({
		verdict: "nothing to compare",
		why: "a replay's call",
	});
});

test("--beside puts one lab beside another, in one pair at most; --alone takes it away", async () => {
	for (const name of ["one", "two", "three"]) await made(name);
	expect((await lab(["lab:two"], { beside: "one" })).exit).toBe(0);
	expect((await columnsOf("one")).map((each) => each.lab)).toEqual([
		"one",
		"two",
	]);
	// the same pair, in the same order, from the one put beside
	expect((await columnsOf("two")).map((each) => each.lab)).toEqual([
		"one",
		"two",
	]);
	const listed = async () =>
		((await (await fetch(url(""))).json()) as { labs: { name: string }[] }).labs
			.map((each) => each.name)
			.filter((name) => ["one", "two", "three"].includes(name))
			.sort();
	expect(await listed()).toEqual(["one", "three"]);

	// two moves to three: one is alone again, and replaced where one holds another
	await lab(["lab:two"], { beside: "three" });
	expect(records.labs.get("one")?.beside).toBeUndefined();
	expect(records.labs.get("three")?.beside).toBe("two");
	await lab(["lab:one"], { beside: "three" });
	expect(await listed()).toEqual(["three", "two"]);
	// a lab put beside loses its own, and any link to the lab it joins goes
	await lab(["lab:three"], { beside: "two" });
	expect(records.labs.get("three")?.beside).toBeUndefined();
	expect(records.labs.get("two")?.beside).toBe("three");

	const answer = await lab(["lab:two"], { alone: true });
	expect(answer).toMatchObject({ exit: 0, acted: true });
	expect(answer.address).toEndWith("/lab:two");
	expect(await columnsOf("two")).toHaveLength(1);
	expect(records.labs.get("three")).toBeDefined();
	// the one shown beside another says it too, and is a row of the list again
	await lab(["lab:three"], { beside: "two" });
	expect(await listed()).toEqual(["one", "two"]);
	await lab(["lab:three"], { alone: true });
	expect(records.labs.get("two")?.beside).toBeUndefined();
	expect(await listed()).toEqual(["one", "three", "two"]);

	const asked = await lab([], {
		"from-request": "r.json",
		as: "four",
		beside: "one",
	});
	expect(asked.address).toEndWith("/lab:one");
	expect(records.labs.get("one")?.beside).toBe("four");

	for (const [args, flags, why] of [
		[["lab:one"], { beside: "one" }, "cannot be beside itself"],
		[["lab:one"], { beside: "none" }, "no lab none"],
		[["lab:none"], { beside: "one" }, "no lab none"],
		[["lab:one"], { alone: true, beside: "two" }, "--alone takes"],
	] as const) {
		const refused = await lab([...args], { ...flags });
		expect(refused.exit).toBe(2);
		expect(refused.text).toContain(why);
	}
});

test("alone as recorded, one column; its files changed, two; the edit's column says why it cannot go", async () => {
	await made("edit");
	const [only, none] = await columnsOf("edit");
	expect(none).toBeUndefined();
	expect(only).toMatchObject({
		of: "recorded",
		isEdited: false,
		address: "lab:edit",
		node: "edit",
		parameters: {
			model: "claude-haiku-5-5",
			effort: "low",
			stream: true,
		},
	});
	const system = join(labFolder("edit"), "system[0].system.md");
	// line endings alone are no edit
	const params = join(labFolder("edit"), "params.json");
	writeFileSync(params, readFileSync(params, "utf8").replace(/\n/g, "\r\n"));
	expect(await columnsOf("edit")).toHaveLength(1);

	writeFileSync(system, "You count syllables.");
	const [recorded, edit] = await columnsOf("edit");
	expect(recorded).toMatchObject({ of: "recorded", isEdited: false });
	expect(edit).toMatchObject({
		of: "files",
		isEdited: true,
		address: "v:edit-2",
	});
	expect(JSON.stringify(edit?.request)).toContain("syllables");
	expect(JSON.stringify(recorded?.request)).toContain("words");

	// half saved: the last request that could be read, and why in one line
	writeFileSync(params, "{");
	const [, half] = await columnsOf("edit");
	expect(half?.stop).toStartWith("params.json is not JSON");
	expect(half?.stop).not.toContain("\n");
	expect(JSON.stringify(half?.request)).toContain("syllables");
	expect(await run("edit", "files", 1)).toMatchObject({ status: 409 });
});

test("an edit before a thinking block says so, the recorded call shown", async () => {
	const body = {
		model: "claude-haiku-5-5",
		max_tokens: 9,
		messages: [
			{ role: "user", content: "hi" },
			{
				role: "assistant",
				content: [{ type: "thinking", thinking: "hm", signature: "s" }],
			},
			{ role: "user", content: "again" },
		],
	};
	await labVerb(context, {
		verb: "lab",
		args: [],
		flags: { "from-request": "r.json", as: "thought" },
		folder,
		inputText: JSON.stringify(body),
	});
	writeFileSync(
		join(labFolder("thought"), "messages[0].content[0].user.md"),
		"hello",
	);
	const [, edit] = await columnsOf("thought");
	expect(edit?.stop).toBe(
		"an edit before a thinking block: its signature no longer holds",
	);
});

test("Copy takes every kind of block, up to and with it, adding nothing before the messages", async () => {
	await made("copied");
	const [column] = await columnsOf("copied");
	expect(
		column?.blocks.map((block) => [block.address, block.role, block.toolName]),
	).toEqual([
		["tools[0]", "tool", "count"],
		["tools[1]", "tool", "ask"],
		["system[0]", "system", undefined],
		["output_config.format", "answer format", undefined],
		["messages[0].content[0]", "user", undefined],
		["messages[1].content[0]", "assistant", "count"],
		["messages[2].content[0]", "user", "count"],
	]);
	expect(column?.blocks.at(-1)?.cacheMarker).toEqual({
		ttl: "1h",
		isAutomatic: true,
	});
	const copy = async (block: string) =>
		(await (
			await fetch(url(`/copied/copy?of=recorded&block=${block}`))
		).json()) as { body: Record<string, unknown>; added: string[] };
	const toFirstTool = await copy("tools[0]");
	expect(toFirstTool.added).toEqual([]);
	expect(toFirstTool.body).toEqual({
		model: REQUEST.model,
		max_tokens: 64,
		cache_control: REQUEST.cache_control,
		output_config: { effort: "low" },
		tools: [REQUEST.tools[0]],
	});
	expect((await copy("output_config.format")).body).toEqual({
		model: REQUEST.model,
		max_tokens: 64,
		cache_control: REQUEST.cache_control,
		tools: REQUEST.tools,
		system: REQUEST.system,
		output_config: REQUEST.output_config,
	});
	// up to and with the block and no more: no answer format, no first user turn, no placeholder result
	expect(await copy("system[0]")).toMatchObject({ sendable: true, added: [] });
	expect((await copy("system[0]")).body).toEqual({
		model: REQUEST.model,
		max_tokens: 64,
		cache_control: REQUEST.cache_control,
		output_config: { effort: "low" },
		tools: REQUEST.tools,
		system: REQUEST.system,
	});
	expect(await copy("messages[1].content[0]")).toMatchObject({
		sendable: true,
		added: [],
		body: { messages: REQUEST.messages.slice(0, 2) },
	});
	expect((await copy("messages[2].content[0]")).body).toEqual(REQUEST);
});

test("a Run sends one column alone: the recorded one moves no file and no base, the edit moves the base", async () => {
	setDailyBudget(records, 5, "yes", clock().toISOString());
	await made("ran");
	const system = join(labFolder("ran"), "system[0].system.md");
	writeFileSync(system, "You count syllables.");
	const index = () =>
		readFileSync(join(labFolder("ran"), ".lab", "index.json"), "utf8");
	const before = index();

	sent.length = 0;
	expect(await run("ran", "recorded", 2)).toEqual({
		status: 200,
		body: { started: 2 },
	});
	let [recorded, edit] = await settled("ran");
	expect(sent.map((each) => each.key)).toEqual([KEY, KEY]);
	for (const each of sent)
		expect(JSON.stringify(each.body)).toContain("You count words.");
	expect(namesOf(recorded)).toEqual(["run 1", "run 2"]);
	expect(namesOf(edit)).toEqual([]);
	expect(index()).toBe(before);
	expect(readFileSync(system, "utf8")).toBe("You count syllables.");
	expect(recorded?.answers[0]).toMatchObject({
		status: "answered",
		parts: [{ type: "text", text: "four words" }],
		tokensOut: 2,
	});
	expect(recorded?.costEach).toBeGreaterThan(0);

	sent.length = 0;
	let release = () => {};
	held = new Promise((resolve) => {
		release = resolve;
	});
	expect((await run("ran", "files", 1)).status).toBe(200);
	// a second press while its samples are under way
	expect((await run("ran", "files", 1)).status).toBe(409);
	release();
	[recorded, edit] = await settled("ran");
	expect(sent).toHaveLength(1);
	expect(JSON.stringify(sent[0]?.body)).toContain("syllables");
	expect(namesOf(recorded)).toEqual(["run 1", "run 2"]);
	expect(namesOf(edit)).toEqual(["run 1"]);
	expect(edit?.address).toBe("v:ran-2");
	expect(records.variants.get("ran-2")?.parent).toBe("ran");
	expect(JSON.parse(index()).base).toBe("ran-2");

	expect((await run("ran", "files", 51)).status).toBe(400);
	expect((await run("none", "files", 1)).status).toBe(404);
});

test("each stop: the budget, no budget, a model with no price, no key", async () => {
	const stopOfPage = async (name: string) => (await columnsOf(name))[0]?.stop;
	await made("stopped");
	expect(await stopOfPage("stopped")).toBeUndefined();

	setDailyBudget(records, 0.000001, "yes", clock().toISOString());
	expect(await stopOfPage("stopped")).toMatch(
		/^3 runs could pass today's budget: .+ left of .+\. Tell your agent how much more it may spend today\.$/,
	);
	const posted = await run("stopped", "recorded", 7);
	expect(posted.status).toBe(409);
	expect((posted.body as { stop: string }).stop).toStartWith("7 runs could");

	records.meta.set("daily_budget", "");
	expect(await stopOfPage("stopped")).toBeUndefined();
	expect((await run("stopped", "recorded", 7)).body).toEqual({
		stop: "No daily budget yet. Tell your agent one to run more.",
	});

	setDailyBudget(records, 5, "yes", clock().toISOString());
	const params = join(labFolder("stopped"), "params.json");
	writeFileSync(
		params,
		readFileSync(params, "utf8").replace(REQUEST.model, "house-model-7"),
	);
	expect((await columnsOf("stopped"))[1]?.stop).toBe(
		"No price is known for house-model-7. Tell your agent to run it.",
	);

	envWith("");
	expect(await stopOfPage("stopped")).toBe(noKeyText(folder));
	expect((await run("stopped", "recorded", 1)).body).toEqual({
		stop: noKeyText(folder),
	});
	envWith(KEY);
});

test("the key: from the env file langgraph.json names, an inline env too; never from the bench's environment", () => {
	const inline = join(home, "inline");
	mkdirSync(inline);
	writeFileSync(join(inline, "langgraph.json"), '{"env":{"OTHER":"x"}}');
	const held = process.env.ANTHROPIC_API_KEY;
	process.env.ANTHROPIC_API_KEY = "of-the-shell";
	try {
		expect(appKeyOf(inline)).toBeUndefined();
	} finally {
		if (held === undefined) delete process.env.ANTHROPIC_API_KEY;
		else process.env.ANTHROPIC_API_KEY = held;
	}
	writeFileSync(
		join(inline, "langgraph.json"),
		`{"env":{"ANTHROPIC_API_KEY":"${KEY}"}}`,
	);
	expect(appKeyOf(inline)).toEqual({ apiKey: KEY });
});

test("the key under the name the app gives it: gbench.json says it, its base URL's too; a key pasted there is refused, never quoted", () => {
	const named = join(home, "named");
	mkdirSync(named);
	writeFileSync(join(named, "langgraph.json"), '{"graphs":{},"env":".env"}');
	writeFileSync(
		join(named, ".env"),
		`AI_API_KEY=${KEY}\nAI_BASE_URL=http://127.0.0.1:1\n`,
	);
	expect(appKeyOf(named)).toBeUndefined();
	expect(noKeyText(named)).toContain('{ "lab": { "key": "<its name>" } }');

	const says = (lab: unknown) =>
		writeFileSync(join(named, "gbench.json"), JSON.stringify({ lab }));
	says({ key: "AI_API_KEY", "base url": "AI_BASE_URL" });
	expect(appKeyOf(named)).toEqual({
		apiKey: KEY,
		baseUrl: "http://127.0.0.1:1",
	});
	says({ key: "AI_API_KEY" });
	expect(appKeyOf(named)).toEqual({ apiKey: KEY });

	says({ key: "MISSING_KEY" });
	expect(appKeyOf(named)).toBeUndefined();
	expect(noKeyText(named)).toBe(
		"No MISSING_KEY in the app's env file, the name gbench.json gives its key: add it to run.",
	);
	says({ key: KEY });
	expect(appKeyOf(named)).toBeUndefined();
	expect(noKeyText(named)).toContain("never their values");
	expect(noKeyText(named)).not.toContain(KEY);
});

test("putting two side by side says where the person sees both", async () => {
	for (const name of ["left", "right"]) await made(name);
	const seen = "http://localhost:1/#lab:left";
	const paged = { ...context, pageUrl: "http://localhost:1/" };
	const ask = (args: string[], flags: Record<string, string>) =>
		labVerb(paged, {
			verb: "lab",
			args,
			flags,
			folder,
			inputText: JSON.stringify(REQUEST),
		});
	for (const answer of [
		await ask(["lab:right"], { beside: "left" }),
		await ask([], { "from-request": "r.json", as: "newer", beside: "left" }),
	]) {
		expect(answer.page).toBe(seen);
		expect(answer.text).toEndWith(`the page, both side by side: ${seen}`);
	}
});

test("the key is in no file of the bench, answer or record, an error that quotes it included", async () => {
	await made("secret");
	refuses = true;
	const posted = await run("secret", "recorded", 1);
	const columns = await settled("secret");
	refuses = false;
	expect(columns[0]?.answers[0]?.error).toContain("no such [key]");
	expect(sent.at(-1)?.key).toBe(KEY);
	const listed = await (await fetch(url(""))).text();
	for (const said of [JSON.stringify(posted), JSON.stringify(columns), listed])
		expect(said).not.toContain(KEY);
	const files = (at: string): string[] =>
		readdirSync(at).flatMap((name) => {
			const path = join(at, name);
			return statSync(path).isDirectory() ? files(path) : [path];
		});
	// everything under the home but the app's own folders
	const bench = files(home).filter(
		(path) =>
			path !== envFile &&
			!["inline", "named"].some((each) => path.startsWith(join(home, each))),
	);
	expect(bench.length).toBeGreaterThan(5);
	for (const path of bench)
		expect({ path, holds: readFileSync(path).includes(KEY) }).toEqual({
			path,
			holds: false,
		});
});

test("a purge that removes a lab nulls every beside naming it", async () => {
	await made("kept");
	records.runs.create({
		graphId: "agent",
		name: "r1",
		threadId: "t1",
		runId: "lg-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt: clock().toISOString(),
	});
	records.labs.create({
		name: "gone",
		source: {
			from: "call",
			address: "agent/r1/0001",
			graphId: "agent",
			node: "think",
			n: 1,
		},
		folder: join(home, "gone"),
	});
	records.labs.setBeside("kept", "gone");
	records.deleteRuns([{ graphId: "agent", name: "r1", runId: "lg-1" }]);
	expect(records.labs.get("gone")).toBeUndefined();
	expect(records.labs.get("kept")?.beside).toBeUndefined();
});

test("an edit undone is gone: a half-saved file then shows the last request read, the recorded one", async () => {
	await made("undone");
	const system = join(labFolder("undone"), "system[0].system.md");
	const params = join(labFolder("undone"), "params.json");
	const words = readFileSync(system, "utf8");
	writeFileSync(system, "You count syllables.");
	await columnsOf("undone");
	writeFileSync(system, words);
	await columnsOf("undone");
	writeFileSync(params, "{");
	const [, half] = await columnsOf("undone");
	expect(half?.stop).toStartWith("params.json is not JSON");
	expect(JSON.stringify(half?.request)).toContain("You count words.");
});

test("a Run whose first sample fails says how many were not sent", async () => {
	setDailyBudget(records, 5, "yes", clock().toISOString());
	await made("unsent");
	sent.length = 0;
	refuses = true;
	await run("unsent", "recorded", 3);
	const [column] = await settled("unsent");
	refuses = false;
	expect(sent).toHaveLength(1);
	expect(column?.answers).toHaveLength(1);
	expect(column?.answers[0]).toMatchObject({ status: "failed", notSent: 2 });
});

test("a replay's address opens its call where the replay read as a run holds it", async () => {
	const experiment = records.experiments.add("linked?", setupOf());
	const id = `exp:${experiment.n}/c1/original/1`;
	records.samples.add({
		id,
		caseName: "c1",
		version: "original",
		commit: "abc",
		nodes: [],
		sources: {},
		calls: [
			{
				node: "think",
				step: "think",
				usage: { output: 1 },
				cost: 0,
				cache: { read: 0, write: 0 },
				request: REQUEST,
			},
		],
		cost: 0,
		cache: { read: 0, write: 0 },
		ms: 1,
	});
	await lab([`exp:${experiment.n}/original/c1/1/1`], { as: "linked" });
	const href = async () => (await columnsOf("linked"))[0]?.href;
	expect(await href()).toBe(`#exp:${experiment.n}/c1/original/1`);

	// what the version's server's hook writes of that replay
	const captured = join(records.project.captureFolder, "versions", "original");
	mkdirSync(captured, { recursive: true });
	writeFileSync(
		join(captured, "7.jsonl"),
		`${[
			JSON.stringify({
				type: "invoke",
				t: Date.now(),
				pid: 7,
				entry: "e1",
				root_run_id: "e1",
				run_id: "replayed-run",
				graph: "intake",
				replay: id,
				input: {},
				configurable: {},
			}),
			...callLines(
				7,
				1,
				Date.now(),
				tagsOf("think", { run_id: "replayed-run", entry: "e1" }),
			),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, {
		folder: records.project.captureFolder,
		clock,
		isGone: () => true,
	});
	const name = `exp:${experiment.n}~c1~original~1`;
	expect(await href()).toBe(`#intake/${name}/0001?tool=calls`);
});
