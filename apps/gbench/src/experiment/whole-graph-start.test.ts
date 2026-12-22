// From kept invocations to a whole graph's experiment (store-capture §6, §15; spec tests 18 and the draft part of 19):
// `start <graph>` drafts the file, its placeholders refused by line, `--dry-run` names the exact cases and every reason a
// replay won't reproduce, `start` pins that list; `--check` says its new spelling; a missing path is never drafted.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { callLines } from "../calls/capture-fixture-files";
import type { VerbContext } from "../lib/verb-handler";
import { Records } from "../records";
import { Runs } from "../runs";
import { Overview } from "./overview";
import { startVerbOf } from "./start-verb";

const NOW = Date.parse("2026-12-21T10:00:00Z");
const line = (fields: object) =>
	JSON.stringify({ t: NOW - 1000, pid: 5, ...fields });

/** An invocation of intake in the app: it read its document, and asked the model once. */
const invoked = (
	entry: string,
	userId: string,
	dataVersion = "4",
	more: string[] = [],
) => [
	line({
		type: "invoke",
		entry,
		root_run_id: entry,
		graph: "intake",
		input: { userId },
		configurable: {},
		dataVersion,
	}),
	line({
		type: "item",
		hash: `h-${userId}`,
		namespace: ["documents", userId],
		key: "d1",
		value: { text: userId },
	}),
	line({
		type: "snapshot",
		entry,
		namespace: ["documents", userId],
		items: [`h-${userId}`],
	}),
	...callLines(
		5,
		Number(entry.slice(1)),
		NOW - 900,
		{ root_run_id: entry, entry, node: "read", graph_id: "intake" },
		{ request: '{"model":"claude-haiku-5-5"}' },
	),
	...more,
];

function projectWith(invocations: string[][]) {
	const root = mkdtempSync(join(tmpdir(), "gbench-whole-"));
	const folder = join(root, "app");
	mkdirSync(folder);
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({
			graphs: { intake: "./intake.ts:graph", application: "./app.ts:graph" },
		}),
	);
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ dataVersion: "4" }),
	);
	const git = (...args: string[]) =>
		spawnSync("git", ["-C", folder, ...args], {
			encoding: "utf8",
			windowsHide: true,
		});
	git("init", "-q", "-b", "main");
	git("add", ".");
	git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "the app");
	const clock = () => new Date(NOW);
	const records = Records.open(folder, { home: root, clock });
	records.recordings.start();
	mkdirSync(records.project.captureFolder, { recursive: true });
	writeFileSync(
		join(records.project.captureFolder, "5.jsonl"),
		`${invocations.flat().join("\n")}\n`,
	);
	Calls.captured.readNow(records, {
		folder: records.project.captureFolder,
		clock,
		isGone: () => false,
		keptCall: (call: Parameters<typeof Runs.keepAppRun>[2]) =>
			Runs.keepAppRun(records, folder, call, false),
		keptEntry: (invoke: Parameters<typeof Runs.keepEntry>[2]) =>
			Runs.keepEntry(records, folder, invoke),
	});
	const context: VerbContext<Records> = {
		folder,
		clock,
		authHeader: undefined,
		records,
	};
	const start = (
		typed: string,
		flags: Record<string, boolean> = {},
	): Promise<VerbAnswer> =>
		startVerbOf()(context, {
			verb: "start",
			args: [typed],
			typed,
			flags,
			folder,
		} as never);
	return { folder, records, start };
}

const filled = (text: string) =>
	text
		.replace(
			'"<fill: what the person wants to see, in their words>"',
			"Profiles that say only what the documents say",
		)
		.replace(
			'"<fill: a name>": "<fill: which of two is better, a question in plain words>"',
			"true to the documents: Which profile says only what its documents say?",
		);

test("19, the draft: start <graph> writes experiments/<graph>.yaml from what is kept, each value to write a placeholder the dry run refuses by line", async () => {
	const { folder, start } = projectWith([
		invoked("e1", "u1"),
		invoked("e2", "u2"),
	]);
	const drafted = await start("intake");
	expect(drafted.exit).toBe(EXIT.done);
	expect(drafted.text.split("\n")[0]).toBe(
		"drafted experiments/intake.yaml, untracked, in your checkout: graph intake (2 kept), store touched (documents), may pay for claude-haiku-5-5",
	);
	expect(drafted.text).toContain(
		"fill: see, what the person wants to see, in their words",
	);
	expect(drafted.next).toEqual([
		"gbench start experiments/intake.yaml --dry-run",
	]);
	const draft = readFileSync(
		join(folder, "experiments", "intake.yaml"),
		"utf8",
	);
	expect(draft).toContain(
		"  work_on: intake\n  cases: { from: intake, at most: 24 }\n  safe to replay: all\n",
	);
	const dry = await start("experiments/intake.yaml", { "dry-run": true });
	expect(dry.exit).toBe(EXIT.refused);
	expect(dry.text).toContain(
		"line 3: fill: what the person wants to see, in their words",
	);
	expect(dry.text).toContain(
		"line 10: fill: which of two is better, a question in plain words",
	);
	expect((await start("intake")).next).toEqual([
		"gbench start experiments/intake.yaml --dry-run",
	]);
	const missing = await start("experiments/intak.yaml");
	expect([missing.text, missing.next]).toEqual([
		"no file experiments/intak.yaml: did you mean experiments/intake.yaml?",
		["gbench start experiments/intake.yaml --dry-run"],
	]);
	expect((await start("experiments/application.yaml")).text).toBe(
		"no file experiments/application.yaml; gbench start application drafts experiments/application.yaml",
	);
	const old = await start("experiments/intake.yaml", { check: true });
	expect([old.exit, old.next]).toEqual([
		EXIT.stillRunning,
		["gbench start experiments/intake.yaml --dry-run"],
	]);
});

test("19, the draft: none kept of the graph asked, the graph with the most; none kept at all, the lines that keep a first one", async () => {
	expect(
		(await projectWith([invoked("e1", "u1")]).start("application")).text,
	).toContain("graph intake (1 kept), as application has none kept");
	const none = await projectWith([]).start("intake");
	expect(none.text).toBe(
		[
			"no kept run of intake: nothing to draft from",
			"ask: gbench record <your app's start command> --ok '<their words>'",
			"fill: gbench run intake --input-file <input.json> --seed <file|run>, for a state the app hasn't reached",
		].join("\n"),
	);
	expect(none.next).toEqual([]);
});

test("18: --dry-run names the exact cases it would pin and each reason: stale, outside traffic (a TCP connection too), a semantic query, an unnamed graph; the page shows its setup", async () => {
	const outside = (entry: string, kind: string, host: string) =>
		line({
			type: "outside_read",
			entry,
			node: "read",
			step: 1,
			kind,
			host,
			...(kind === "http" ? { path: "/v1" } : {}),
		});
	const { folder, records, start } = projectWith([
		invoked("e1", "u1", "4", [outside("e1", "tcp", "db.internal:5432")]),
		invoked("e2", "u2", "4", [
			line({
				type: "store",
				entry: "e2",
				node: "read",
				step: 1,
				seq: 1,
				op: "search",
				namespace: ["documents", "u2"],
				query: "skills",
				result: [],
			}),
		]),
		invoked("e3", "u3", "3"),
	]);
	records.runs.create({
		graphId: "LangGraph",
		name: "r1",
		threadId: "t9",
		runId: "lg-9",
		startedBy: "app",
		byBench: false,
		worktree: folder,
		commit: "",
	});
	await start("intake");
	const path = join(folder, "experiments", "intake.yaml");
	writeFileSync(
		path,
		filled(readFileSync(path, "utf8")).replace(
			'"<fill: all, once replaying writes and sends nothing for real; reached outside: read → db.internal:5432>"',
			"all",
		),
	);
	const dry = await start("experiments/intake.yaml", { "dry-run": true });
	expect(dry.text).toContain(
		'intake · 2 cases chosen of 3 kept · 1 cannot be replayed (r3: recorded under dataVersion "3", the original declares "4": stale; record it again)',
	);
	expect(dry.text).toContain("\n  r1, r2\n");
	expect(dry.text).toContain(
		"outside traffic, replayed against the world as it is now: read → db.internal:5432 (r1)",
	);
	expect(dry.text).toContain(
		'semantic query not reproduced (search ["documents","u2"] "skills"): the private store has no vectors (r2)',
	);
	expect(dry.text).toContain(
		'a run of graph "LangGraph" (no served graph has this name): name it, compile({ name: "intake" }), or invoke with { metadata: { graph_id: "intake" } }',
	);
	expect((dry.data as { cases: string[] }).cases).toEqual(["r1", "r2"]);
	expect(Overview.of(records).setups?.[0]).toMatchObject({
		file: "experiments/intake.yaml",
		graph: "intake",
		done: 3,
		checked: {
			chosen: 2,
			of: 3,
			stale: 1,
			outside: ["read → db.internal:5432"],
		},
	});
});
