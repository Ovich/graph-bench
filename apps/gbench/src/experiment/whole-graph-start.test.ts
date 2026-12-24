// From kept invocations to a whole graph's experiment (store-capture §6, §15; spec tests 18 and the draft part of 19):
// `start <graph>` drafts the file, its placeholders refused by line, a try says every reason a replay of its cases won't
// reproduce; `--check` says its new spelling; a missing path is never drafted.

import { expect, test } from "bun:test";
import {
	appendFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { callLines } from "../calls/capture-fixture-files";
import { stepCasesSaid } from "../cases";
import { git } from "../lib/git-fixture";
import type { VerbContext } from "../lib/verb-handler";
import { Recording, recordVerbWith } from "../recording";
import { poolLines } from "../recording/pool-status";
import { Records } from "../records";
import { Runs } from "../runs";
import { Versions } from "../versions";
import { everyCaseChecked } from "./cases-checked.fixture";
import { mostKeptGraphOf } from "./draft";
import { Overview } from "./overview";
import { startVerb } from "./start-verb";
import { experimentToTry } from "./trying";

const NOW = Date.parse("2026-12-21T10:00:00Z");
const line = (fields: object) =>
	JSON.stringify({ t: NOW - 1000, pid: 5, ...fields });

/** An invocation of intake in the app: it read its document, and asked the model once. */
const invoked = (entry: string, userId: string, more: string[] = []) => [
	line({
		type: "invoke",
		entry,
		root_run_id: entry,
		graph: "intake",
		input: { userId },
		configurable: {},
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
	writeFileSync(join(folder, "gbench.json"), "{}");
	git(folder, "init", "-q", "-b", "main");
	git(folder, "add", ".");
	git(folder, "commit", "-qm", "the app");
	const clock = () => new Date(NOW);
	const records = Records.open(folder, { home: root, clock });
	records.recordings.start();
	mkdirSync(records.project.captureFolder, { recursive: true });
	/** More of the app's lines, read in as the instance does. */
	const keep = (more: string[][]) => {
		appendFileSync(
			join(records.project.captureFolder, "5.jsonl"),
			`${more.flat().join("\n")}\n`,
		);
		Calls.captured.readNow(records, {
			folder: records.project.captureFolder,
			clock,
			isGone: () => false,
			keptCall: (call: Parameters<typeof Runs.keepAppRun>[2]) =>
				Runs.keepAppRun(records, folder, call, false),
			rootsClosed: (closings: Parameters<typeof Runs.closeEntryRuns>[1]) =>
				Runs.closeEntryRuns(records, closings),
			keptEntry: (invoke: Parameters<typeof Runs.keepEntry>[2]) =>
				Runs.keepEntry(records, folder, invoke),
		});
	};
	keep(invocations);
	const context: VerbContext<Records> = {
		folder,
		clock,
		authHeader: undefined,
		records,
	};
	// as main.ts hands it over: the first word resolved where it was typed, a bare graph name too
	const start = (
		typed: string,
		flags: Record<string, boolean> = {},
		...goal: string[]
	): Promise<VerbAnswer> =>
		startVerb(context, {
			verb: "start",
			args: [resolve(folder, typed), ...goal],
			typed,
			flags,
			folder,
		} as never);
	/** What a try says before it asks for any case: its file taken, a tags script changed said. */
	const taken = async (typedIn = folder) => {
		const notes: string[] = [];
		await experimentToTry(
			{
				...context,
				folder: typedIn,
				records: Records.at(records, typedIn),
				notes,
			},
			{ name: "v1" },
		);
		return notes;
	};
	return { folder, records, start, taken, keep, context };
}

/** The draft written whole, on what was recorded before it opens. */
const filled = (text: string) =>
	text
		.replace(
			"  safe to replay:",
			"  cases: { from: recording:1 }\n  safe to replay:",
		)
		.replace(
			'"<fill: what the person wants to see, in their words>"',
			"Profiles that say only what the documents say",
		)
		.replace(
			'"<fill: a name>": "<fill: which of two is better, a question in plain words>"',
			"true to the documents: Which profile says only what its documents say?",
		);

test("19, the draft: start <graph> writes experiments/<graph>.yaml from what is kept, each value to write a placeholder start refuses by line", async () => {
	const { folder, start } = projectWith([
		invoked("e1", "u1"),
		invoked("e2", "u2"),
	]);
	const drafted = await start("intake");
	expect(drafted.exit).toBe(EXIT.done);
	expect(drafted.text.split("\n")[0]).toBe(
		"drafted experiments/intake.yaml, untracked, in your checkout: graph intake (2 recorded), store touched (documents), may pay for claude-haiku-5-5",
	);
	expect(drafted.text).toContain(
		"fill: see, what the person wants to see, in their words",
	);
	expect(drafted.next).toEqual(["gbench start experiments/intake.yaml"]);
	const draft = readFileSync(
		join(folder, "experiments", "intake.yaml"),
		"utf8",
	);
	// the person said nothing of the models: they stand with what the agent decides
	expect(draft).toContain(
		"agent:\n  work_on: intake\n  may pay for: [claude-haiku-5-5]\n  safe to replay: all\n",
	);
	const dry = await start("experiments/intake.yaml");
	expect(dry.exit).toBe(EXIT.refused);
	expect(dry.text).toContain(
		"line 3: fill: what the person wants to see, in their words",
	);
	// a question not written yet is none, never a fault before one was asked
	expect(dry.text).not.toContain("line 10");
	expect((await start("intake")).next).toEqual([
		"gbench start experiments/intake.yaml",
	]);
	const missing = await start("experiments/intak.yaml");
	expect([missing.text, missing.next]).toEqual([
		"no file experiments/intak.yaml: did you mean experiments/intake.yaml?",
		["gbench start experiments/intake.yaml"],
	]);
	expect((await start("experiments/application.yaml")).text).toBe(
		"no file experiments/application.yaml; gbench start application drafts experiments/application.yaml",
	);
	const old = await start("experiments/intake.yaml", { check: true });
	expect([old.exit, old.next]).toEqual([
		EXIT.refused,
		["gbench start experiments/intake.yaml"],
	]);
});

test("T85: bare start's proposal: records it can't read are said, never swallowed", () => {
	const { context } = projectWith([invoked("e1", "u1")]);
	expect(mostKeptGraphOf(context)?.graph).toBe("intake");
	const failing = {
		...context,
		records: {
			...context.records,
			poolOf: () => {
				throw new Error("the records could not be read");
			},
		},
	} as unknown as VerbContext<Records>;
	expect(() => mostKeptGraphOf(failing)).toThrow(
		"the records could not be read",
	);
});

test("19, the draft: only the graph named is drafted, with nothing recorded of it too", async () => {
	// T85: never another graph than the one named; bare start proposes the one with the most recorded as a line
	const { folder, start, context } = projectWith([invoked("e1", "u1")]);
	const bare = await startVerb(context, {
		verb: "start",
		args: [],
		flags: {},
		folder,
	} as never);
	expect([bare.text, bare.next]).toEqual([
		"start takes the experiment's file, or a graph to draft one for; intake has the most recorded, 1",
		["gbench start intake", "gbench start --help"],
	]);
	expect(existsSync(join(folder, "experiments"))).toBe(false);
	const drafted = await start("application");
	expect(drafted.exit).toBe(EXIT.done);
	expect(drafted.text.split("\n")[0]).toBe(
		"drafted experiments/application.yaml, untracked, in your checkout: graph application",
	);
	const path = join(folder, "experiments", "application.yaml");
	const draft = readFileSync(path, "utf8");
	expect(draft).toMatch(/\nagent:\n[\s\S]*\n {2}# may pay for: \[<model>, …\]/);
	expect(existsSync(join(folder, "experiments", "intake.yaml"))).toBe(false);
	writeFileSync(
		path,
		filled(draft).replace("  cases: { from: recording:1 }\n", ""),
	);
	const opened = await start("experiments/application.yaml");
	expect(opened.text).toStartWith("exp:1 opened · measured from ");
	expect(opened.text).toContain("\n  no case yet, recording is on\n");
	expect(opened.next).toEqual(["play the app: recording is on"]);
});

test("18: each reason a replay won't reproduce a case is told before it is sent: outside traffic (a TCP connection too), a semantic query, an unnamed graph", async () => {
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
	const { folder, records, start, context } = projectWith([
		invoked("e1", "u1", [outside("e1", "tcp", "db.internal:5432")]),
		invoked("e2", "u2", [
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
		[
			line({
				type: "status",
				phase: "unserved_graph",
				graph: "Unnamed",
				t: NOW,
			}),
		],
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
	// CLI decision 5: outside traffic seen, so the draft leaves safe to replay to fill, and start refuses until then
	writeFileSync(path, filled(readFileSync(path, "utf8")));
	expect((await start("experiments/intake.yaml")).text).toContain(
		"line 8: fill: all, once replaying writes and sends nothing for real; reached outside: read → db.internal:5432",
	);
	writeFileSync(
		path,
		readFileSync(path, "utf8").replace(
			'"<fill: all, once replaying writes and sends nothing for real; reached outside: read → db.internal:5432>"',
			"all",
		),
	);
	const dry = await start("experiments/intake.yaml");
	const told = everyCaseChecked(context).join("\n");
	expect(told).toContain(
		"outside traffic, replayed against the world as it is now: read → db.internal:5432 (r1)",
	);
	expect(told).toContain(
		'semantic query not reproduced (search ["documents","u2"] "skills"): the private store has no vectors (r2)',
	);
	expect(dry.text).toContain(
		'a run of graph "LangGraph" (not in langgraph.json): name it, compile({ name: "<its langgraph.json id>" })',
	);
	expect(dry.text).toContain(
		'a run of graph "Unnamed" (not in langgraph.json): name it, compile({ name: "<its langgraph.json id>" })',
	);
	expect(poolLines(records)).toContain(
		'a run of graph "Unnamed" (not in langgraph.json): name it, compile({ name: "<its langgraph.json id>" })',
	);
});

test("T85: gbench record <n> shows each case's tags, as the tags program gave them", async () => {
	const { folder, records, context } = projectWith([
		invoked("e1", "u1"),
		invoked("e2", "u2"),
	]);
	writeFileSync(
		join(folder, "case-tags.mjs"),
		'export default ({ input }) => ["user:" + input.userId, "lang:en"];',
	);
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ tags: "./case-tags.mjs" }),
	);
	// a changed program tags every kept entry at its first look
	Recording.tagEntries(records, new Set());
	const listed = await recordVerbWith(Runs.cutRecording, stepCasesSaid)(
		context,
		{
			verb: "record",
			args: ["1"],
			flags: {},
			folder,
		},
	);
	expect(listed.text).toMatch(/\n {6}r1 .* tags user:u1, lang:en\n/);
	expect(listed.text).toMatch(/\n {6}r2 .* tags user:u2, lang:en$/);
});

test("V1-12, V1-13: a graph's name comes from the shell as a path and is drafted, its goal kept; a mistyped path gets the file or the graph it meant", async () => {
	const { folder, start } = projectWith([invoked("e1", "u1")]);
	const near = await start("experiments/intak.yaml");
	expect([near.text, near.next]).toEqual([
		"no file experiments/intak.yaml; gbench start intake drafts experiments/intake.yaml",
		["gbench start intake"],
	]);
	const drafted = await start(
		"intake",
		{},
		"Profiles",
		"true",
		"to",
		"documents",
	);
	expect(drafted.text).toStartWith(
		"drafted experiments/intake.yaml, untracked, in your checkout: graph intake (1 recorded)",
	);
	// T85: the agent's goal is its proposal, under agent:; the person's see is left for their words
	expect(drafted.text).toContain(
		"see: your goal stands under agent:, a proposal, until the person says it in their words under person:",
	);
	const path = join(folder, "experiments", "intake.yaml");
	const draft = readFileSync(path, "utf8");
	expect(draft).toContain(
		'agent:\n  see: "Profiles true to documents"\n  work_on: intake\n',
	);
	// the person's block holds its comment alone, and the file opens so
	expect(draft).toMatch(/\nperson:\n {2}# see: [^\n]*\nagent:\n/);
	expect((await start("experiments/intake.yaml")).text).toStartWith(
		"exp:1 opened",
	);
	// PowerShell hands the path over with backslashes
	const typo = await start("experiments\\intak.yaml");
	expect([typo.text, typo.next]).toEqual([
		"no file experiments\\intak.yaml: did you mean experiments/intake.yaml?",
		["gbench start experiments/intake.yaml"],
	]);
});

test("V1-16, V1-18, V1-19, V1-20: an unserved graph, a tag or a tag key no case has, each said for what it is", async () => {
	const { folder, start } = projectWith([
		invoked("e1", "u1"),
		invoked("e2", "u2"),
	]);
	await start("intake");
	const path = join(folder, "experiments", "intake.yaml");
	const text = filled(readFileSync(path, "utf8"));
	const startedWith = async (from: string, to: string) => {
		writeFileSync(path, text.replace(from, to));
		return (await start("experiments/intake.yaml")).text;
	};
	const served =
		"its name isn't a served graph id; langgraph.json serves intake, application";
	expect(await startedWith("work_on: intake", "work_on: nope")).toContain(
		`work_on: nope: ${served}`,
	);
	expect(await startedWith("recording:1", "application")).toContain(
		"cases › from: application is another graph than work_on intake; its recordings: recording:1",
	);
	expect(
		await startedWith("recording:1", "recording:1, tags: [stage:none]"),
	).toContain(
		"\n  no case yet, recording is on\n  none of the 2 conversations there is tagged stage:none\n",
	);
});

test("V1-14, V2-6: refused, it keeps the draft as its file is now; right, it opens and drops it", async () => {
	const { folder, records, start } = projectWith([invoked("e1", "u1")]);
	const path = join(folder, "experiments", "intake.yaml");
	await start("intake");
	const drafted = Overview.of(records).setups?.[0]?.drafted;
	const text = readFileSync(path, "utf8").replace(
		"work_on: intake",
		"work_on: application",
	);
	writeFileSync(path, text);
	expect((await start("experiments/intake.yaml")).exit).toBe(EXIT.refused);
	expect(Overview.of(records).setups?.[0]).toMatchObject({
		done: 1,
		graph: "application",
		drafted: drafted ?? {},
	});
	writeFileSync(path, filled(text).replace("application", "intake"));
	const started = await start("experiments/intake.yaml");
	expect(started.text).toStartWith("exp:1 opened · ");
	expect(Overview.of(records).setups).toBeUndefined();
});

test("T24b V1-30: a graph's name cut short gets did-you-mean and its line; so does the file's", async () => {
	const { folder, start } = projectWith([invoked("e1", "u1")]);
	const short = await start("app");
	expect([short.text.split(";")[0], short.next]).toEqual([
		"no served graph app: did you mean application?",
		["gbench start application"],
	]);
	await start("intake");
	const path = join(folder, "experiments", "intake.yaml");
	writeFileSync(
		path,
		filled(readFileSync(path, "utf8")).replace(
			"work_on: intake",
			"work_on: intakx",
		),
	);
	const dry = await start("experiments/intake.yaml");
	expect(dry.text).toContain(
		"work_on: intakx: its name isn't a served graph id: did you mean intake?",
	);
});

test("T39: start run from a subfolder prints each path as it resolves from there, and takes a file from the project root, said", async () => {
	const { folder, context } = projectWith([invoked("e1", "u1")]);
	const below = join(folder, "packages", "graph-server");
	mkdirSync(below, { recursive: true });
	const startBelow = (
		typed: string,
		flags: Record<string, boolean> = {},
	): Promise<VerbAnswer> =>
		// as the CLI sends it (T47): the project's folder, and the one the command was typed in
		startVerb({ ...context, callerFolder: below }, {
			verb: "start",
			args: [resolve(below, typed)],
			typed,
			flags,
			folder,
			callerFolder: below,
		} as never);
	const drafted = await startBelow("intake");
	expect(drafted.text.split("\n")[0]).toStartWith(
		"drafted ../../experiments/intake.yaml, untracked",
	);
	expect(drafted.next).toEqual(["gbench start ../../experiments/intake.yaml"]);
	expect(existsSync(join(folder, "experiments", "intake.yaml"))).toBe(true);
	expect((await startBelow("intake")).text).toBe(
		"../../experiments/intake.yaml is there already: not drafted again",
	);
	const fromRoot = await startBelow("experiments/intake.yaml");
	expect(fromRoot.text.split("\n")[0]).toBe(
		"experiments/intake.yaml is not there from your folder: took ../../experiments/intake.yaml, from the project root",
	);
	expect(fromRoot.next).toContain("gbench start ../../experiments/intake.yaml");
	expect((await startBelow("experiments/intak.yaml")).text).toBe(
		"no file experiments/intak.yaml: did you mean ../../experiments/intake.yaml?",
	);
});

test("T70: a try runs a whole graph's reader on what its cases recorded, its store with the run's own calls; one that gives nothing is told by count", async () => {
	const wrote = (entry: string) =>
		line({
			type: "store",
			entry,
			node: "read",
			step: 1,
			seq: 1,
			op: "put",
			namespace: ["profiles"],
			key: entry,
			value: { skills: [] },
		});
	const { folder, records, start, context } = projectWith(
		[1, 2, 3, 4, 5, 6].map((n) => invoked(`e${n}`, `u${n}`, [wrote(`e${n}`)])),
	);
	await start("intake");
	const path = join(folder, "experiments", "intake.yaml");
	writeFileSync(path, `${filled(readFileSync(path, "utf8"))}  read: probe\n`);
	const readers = join(records.project.recordsFolder, "readers");
	mkdirSync(readers, { recursive: true });
	// the probe: what it was given, one line a call, and nothing read
	const given = join(records.project.recordsFolder, "probe-given.jsonl");
	writeFileSync(
		join(readers, "probe.mjs"),
		`import { appendFileSync } from "node:fs"; export default ({ store }) => { appendFileSync(${JSON.stringify(given)}, JSON.stringify(store.changes) + "\\n"); return null; };`,
	);
	expect((await start("experiments/intake.yaml")).exit).toBe(EXIT.done);
	expect(everyCaseChecked(context).join("\n")).toContain(
		"reader probe gives nothing on 6 of 6 as recorded: r5, r4, r1, r2, r3, r6 (reader probe answered null, expected a text or { leftOut }); final state checked on replays only",
	);
	const calls = readFileSync(given, "utf8").trim().split("\n");
	expect(calls).toHaveLength(6);
	expect(JSON.parse(calls[0] ?? "")).toEqual([
		{
			namespace: ["profiles"],
			key: "e5",
			change: "add",
			after: { skills: [] },
		},
	]);
});

test("T131: cases a changed case-tags script tags otherwise are re-tagged by the next try, said once", async () => {
	const { folder, records, start, taken } = projectWith([
		invoked("e1", "u1"),
		invoked("e2", "u2"),
	]);
	const tagsWith = (body: string) =>
		writeFileSync(join(folder, "case-tags.mjs"), `export default ${body};`);
	tagsWith('() => ["lang:en"]');
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ tags: "./case-tags.mjs" }),
	);
	Recording.tagEntries(records, new Set());
	await start("intake");
	const path = join(folder, "experiments", "intake.yaml");
	writeFileSync(path, filled(readFileSync(path, "utf8")));
	await start("experiments/intake.yaml");
	expect(await taken()).toEqual([]);
	// the same size, another content: the script's bytes decide, never its time
	tagsWith('() => ["lang:fr"]');
	expect(await taken()).toEqual(["re-tagged 2 cases (case-tags changed)"]);
	expect(records.entries.kept().map((each) => each.tags)).toEqual([
		["lang:fr"],
		["lang:fr"],
	]);
	expect(await taken()).toEqual([]);
	// the instance's own tick saw the script change first: still said, once
	tagsWith('() => ["lang:es"]');
	await Bun.sleep(5_100);
	Recording.tagEntries(records, new Set());
	expect(await taken()).toEqual(["re-tagged 2 cases (case-tags changed)"]);
	expect(await taken()).toEqual([]);
}, 30_000);

test("SH-5: tries typed in turn in the work folder, another checkout and the project's re-tag nothing while the script says the same; a script changed is taken once", async () => {
	const { folder, records, start, taken } = projectWith([
		invoked("e1", "u1"),
		invoked("e2", "u2"),
	]);
	const script = (at: string, lang: string, end = "\n") =>
		writeFileSync(
			join(at, "case-tags.mjs"),
			`// the language${end}export default () => ["lang:${lang}"];${end}`,
		);
	script(folder, "en");
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ tags: "./case-tags.mjs" }),
	);
	git(folder, "add", ".");
	git(folder, "commit", "-qm", "tags");
	const [work, other] = ["work", "other"].map((name) => {
		const made = resolve(folder, "..", name);
		git(folder, "worktree", "add", "-q", "-b", name, made);
		// as git writes it on Windows
		script(made, "en", "\r\n");
		return made;
	}) as [string, string];
	Versions.workFolders.propose(records, work, folder);
	Recording.tagEntries(records, new Set());
	await start("intake");
	const path = join(folder, "experiments", "intake.yaml");
	writeFileSync(path, filled(readFileSync(path, "utf8")));
	await start("experiments/intake.yaml");
	for (const typedIn of [work, folder, other, work, folder])
		expect(await taken(typedIn)).toEqual([]);

	// the work folder's own copy, changed there or not, is not the one read
	script(work, "de");
	expect(await taken(work)).toEqual([]);
	script(folder, "fr");
	expect(await taken(work)).toEqual(["re-tagged 2 cases (case-tags changed)"]);
	expect(await taken(folder)).toEqual([]);
	expect(await taken(work)).toEqual([]);
	expect(records.entries.kept().map(({ tags }) => tags)).toEqual([
		["lang:fr"],
		["lang:fr"],
	]);
}, 30_000);

/** An experiment asking for `lang:en`, its two conversations tagged by this program, none where it is not there. */
async function askingForTags(program?: string) {
	const project = projectWith([invoked("e1", "u1"), invoked("e2", "u2")]);
	const { folder, records, start } = project;
	const write = (body: string) =>
		writeFileSync(join(folder, "case-tags.mjs"), body);
	if (program !== undefined) write(program);
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ tags: "./case-tags.mjs" }),
	);
	Recording.tagEntries(records, new Set());
	await start("intake");
	const path = join(folder, "experiments", "intake.yaml");
	writeFileSync(
		path,
		filled(readFileSync(path, "utf8")).replace(
			"recording:1",
			"recording:1, tags: [lang:en]",
		),
	);
	return {
		...project,
		write,
		opened: () => start("experiments/intake.yaml"),
		activity: () =>
			records.activity
				.tail(100)
				.map(({ text }) => text)
				.filter((text) => text.startsWith("case tags:")),
	};
}

test.each([
	[
		"answers an object",
		'export default () => ({ domain: "shop" });',
		'case-tags.mjs answered {"domain":"shop"}, not a list of key:value: such cases have no tag',
	],
	[
		"answers nothing",
		"export default () => {};",
		"case-tags.mjs answered nothing, not a list of key:value: such cases have no tag",
	],
	[
		"throws",
		'export default () => { throw new TypeError("no user\\nat x"); };',
		"case-tags.mjs failed: TypeError: no user: the cases it fails on have no tag",
	],
	[
		"answers an item that is no tag",
		'export default () => ["shop", "user:one"];',
		'case-tags.mjs answered "shop", which is no key:value: such tags are left out',
	],
	[
		"is not there",
		undefined,
		"gbench.json names case-tags.mjs, which is not there: new cases get no tag",
	],
])(
	"TAG-1: a tags program that %s is said once in the Activity, by the brief, and by the line that finds no case",
	async (_, program, fault) => {
		const { records, opened, activity, context } = await askingForTags(program);
		expect(activity()).toEqual([`case tags: ${fault}`]);
		expect(Recording.briefLine(records)).toContain(`\ncase tags: ${fault}`);
		// more cases, or the bench opened again: not said again
		Recording.tagEntries(records, new Set(["e1"]));
		Recording.tagEntries(records, new Set());
		Recording.tagEntries(Records.at(records, context.folder), new Set());
		expect(activity()).toHaveLength(1);
		const answer = await opened();
		expect(answer.exit).toBe(EXIT.done);
		expect(answer.text).toContain(
			`\n  none of the 2 conversations there is tagged lang:en; case tags: ${fault}\n`,
		);
		const repair = "repair case-tags.mjs: it returns a list of key:value";
		expect(answer.next).toEqual([repair]);
		expect(records.entries.kept()).toHaveLength(2);
		const [experiment] = Overview.of(records).experiments;
		expect(experiment?.noCase).toEqual({
			why: `case tags: ${fault}`,
			next: repair,
		});
	},
);

test("TAG-1: a tags program that does not load is said with its error", async () => {
	const { activity } = await askingForTags("export default (;");
	expect(activity()).toHaveLength(1);
	expect(activity()[0]).toMatch(
		/^case tags: case-tags\.mjs failed: .+: the cases it fails on have no tag$/,
	);
});

test("TAG-1: repaired, the program tags its cases again and nothing is said any more; its first text, broken again, is not told twice", async () => {
	const broken = 'export default () => ({ domain: "shop" });';
	const { folder, records, write, opened, activity } =
		await askingForTags(broken);
	// the next look at the program, as an instance opened then
	const looked = () =>
		Recording.tagEntries(Records.at(records, folder), new Set());
	write('export default () => ["lang:en"];');
	looked();
	expect(records.entries.kept().map(({ tags }) => tags)).toEqual([
		["lang:en"],
		["lang:en"],
	]);
	expect(Recording.briefLine(records)).not.toContain("case tags:");
	expect((await opened()).text).toContain("2 conversations");
	write(broken);
	looked();
	expect(Recording.briefLine(records)).toContain("case tags:");
	expect(activity()).toHaveLength(1);
});

test("TAG-1: a program at fault that an earlier bench ran in silence is said at the first look, its cases asked again once", async () => {
	const { folder, records, activity } = await askingForTags(
		"export default () => null;",
	);
	// as an earlier bench left it: the cases kept with no tag, nothing heard
	records.meta.set("tags_program_faults", "");
	Recording.tagEntries(Records.at(records, folder), new Set());
	expect(activity()).toHaveLength(2);
	expect(Recording.tagsFaultOf(records)?.program).toBe("case-tags.mjs");
});
