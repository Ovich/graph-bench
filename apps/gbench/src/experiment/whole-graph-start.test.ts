// From kept invocations to a whole graph's experiment (store-capture §6, §15; spec tests 18 and the draft part of 19):
// `start <graph>` drafts the file, its placeholders refused by line, `--dry-run` names the exact cases and every reason a
// replay won't reproduce, `start` pins that list; `--check` says its new spelling; a missing path is never drafted.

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
import { setCap, spendingOf } from "../cost/spending-cap";
import { git } from "../lib/git-fixture";
import type { VerbContext } from "../lib/verb-handler";
import { Recording, recordVerbWith } from "../recording";
import { poolLines } from "../recording/pool-status";
import { Records } from "../records";
import { ReplayEnded } from "../replay";
import { Runs } from "../runs";
import { mostKeptGraphOf } from "./draft";
import { Overview } from "./overview";
import { startVerbOf } from "./start-verb";
import type { Ways } from "./working";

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
	const ways: Ways = {};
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
		startVerbOf(ways)(context, {
			verb: "start",
			args: [resolve(folder, typed), ...goal],
			typed,
			flags,
			folder,
		} as never);
	return { folder, records, start, keep, ways, context };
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
		"drafted experiments/intake.yaml, untracked, in your checkout: graph intake (2 recorded), store touched (documents), may pay for claude-haiku-5-5",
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
		// the name and the question at one place: one line, both said
		"line 10: fill: a name; fill: which of two is better, a question in plain words",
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
		EXIT.refused,
		["gbench start experiments/intake.yaml --dry-run"],
	]);
});

test("T85: bare start's proposal falls back only on a gbench.json it can't read; any other failure is said, never swallowed", () => {
	const { folder, context } = projectWith([invoked("e1", "u1")]);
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
	writeFileSync(join(folder, "gbench.json"), "{ not json");
	expect(mostKeptGraphOf(context)).toBeUndefined();
});

test("19, the draft: only the graph named is drafted, none kept of it refused with the one that has some; none kept at all, the lines that keep a first one", async () => {
	// T85: never another graph than the one named; bare start proposes the one with the most recorded as a line
	const {
		folder: one,
		start: startOne,
		context,
	} = projectWith([invoked("e1", "u1")]);
	const application = await startOne("application");
	expect(application.exit).toBe(EXIT.refused);
	expect(application.text.split("\n")).toEqual([
		"no recorded case of application: nothing to draft from",
		// C3 #12: recording is on (the fixture's): said, never asked again; the input form the graph takes first
		"recording is on: use the app to make some, or run one: gbench show application --input-example",
		"fill: gbench run application --input-file <input.json> --seed <file|run>, for a graph that reads its store, in a state the app hasn't reached",
		"or another graph: intake has 1 recorded, gbench start intake drafts it",
	]);
	expect(existsSync(join(one, "experiments"))).toBe(false);
	const bare = await startVerbOf()(context, {
		verb: "start",
		args: [],
		flags: {},
		folder: one,
	} as never);
	expect([bare.text, bare.next]).toEqual([
		"start takes the experiment's file, or a graph to draft one for; intake has the most recorded, 1",
		["gbench start intake", "gbench start --help"],
	]);
	expect(existsSync(join(one, "experiments"))).toBe(false);
	const none = await projectWith([]).start("intake");
	expect(none.text).toBe(
		[
			"no recorded case of intake: nothing to draft from",
			"recording is on: use the app to make some, or run one: gbench show intake --input-example",
			"fill: gbench run intake --input-file <input.json> --seed <file|run>, for a graph that reads its store, in a state the app hasn't reached",
		].join("\n"),
	);
	expect(none.next).toEqual([]);
	// C3 #12: recording off, the person's yes to record is what is asked
	const off = projectWith([]);
	off.records.recordings.stop();
	expect((await off.start("intake")).text.split("\n").slice(1, 3)).toEqual([
		"ask: gbench record on --ok '<their words>'",
		"fill: gbench record -- <your app's start command>",
	]);
	// T85: all kept stale: how many and why, never "no kept run"; one dataVersion they share is a way back
	const stale = await projectWith([
		invoked("e1", "u1", "3"),
		invoked("e2", "u2", "3"),
	]).start("intake");
	expect(stale.text.split("\n").slice(0, 3)).toEqual([
		'2 recorded of intake, all stale: recorded under dataVersion "3", gbench.json declares "4"; a store recorded under another is never replayed',
		'fill: "dataVersion": "3" in gbench.json, if the store holds what it held then; else record them again',
		"recording is on: use the app to make some, or run one: gbench show intake --input-example",
	]);
	const beforeAny = await projectWith([
		[(invoked("e1", "u1")[0] as string).replace(',"dataVersion":"4"', "")],
	]).start("intake");
	expect(beforeAny.text.split("\n")[0]).toBe(
		'1 recorded of intake, all stale: recorded under no dataVersion, gbench.json declares "4"; a store recorded under another is never replayed',
	);
	expect(beforeAny.text).not.toContain('fill: "dataVersion"');
	// T85: only stale of the graph asked: answered for it, never another drafted; one with kept runs named as another way
	const { folder: other, start: startOther } = projectWith([
		invoked("e1", "u1", "3"),
		invoked("e2", "u2").map((each) =>
			each
				.replaceAll('"graph":"intake"', '"graph":"application"')
				.replaceAll('"graph_id":"intake"', '"graph_id":"application"'),
		),
	]);
	const asked = await startOther("intake");
	expect(asked.exit).toBe(EXIT.refused);
	expect(asked.text).toStartWith("1 recorded of intake, all stale: ");
	expect(asked.text.split("\n").at(-1)).toBe(
		"or another graph: application has 1 recorded, gbench start application drafts it",
	);
	expect(existsSync(join(other, "experiments"))).toBe(false);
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
	// CLI decision 5: outside traffic seen, so the draft leaves safe to replay to fill, and the dry run refuses until then
	writeFileSync(path, filled(readFileSync(path, "utf8")));
	expect(
		(await start("experiments/intake.yaml", { "dry-run": true })).text,
	).toContain(
		"line 8: fill: all, once replaying writes and sends nothing for real; reached outside: read → db.internal:5432",
	);
	writeFileSync(
		path,
		filled(readFileSync(path, "utf8")).replace(
			'"<fill: all, once replaying writes and sends nothing for real; reached outside: read → db.internal:5432>"',
			"all",
		),
	);
	const dry = await start("experiments/intake.yaml", { "dry-run": true });
	expect(dry.text).toContain(
		"intake · 2 cases chosen of 3 recorded, from 2 of 2 conversations, by the application thread · 1 case cannot be replayed\n  r1, r2\n",
	);
	expect(dry.text).toContain(
		'\n  r3: recorded under dataVersion "3", the original declares "4": stale; record it again\n',
	);
	expect(dry.text).toContain(
		"outside traffic, replayed against the world as it is now: read → db.internal:5432 (r1)",
	);
	expect(dry.text).toContain(
		'semantic query not reproduced (search ["documents","u2"] "skills"): the private store has no vectors (r2)',
	);
	expect(dry.text).toContain(
		'a run of graph "LangGraph" (not in langgraph.json): name it, compile({ name: "<its langgraph.json id>" })',
	);
	expect(dry.text).toContain(
		'a run of graph "Unnamed" (not in langgraph.json): name it, compile({ name: "<its langgraph.json id>" })',
	);
	expect(dry.text).toContain("\n  intake runs for real on ");
	expect(poolLines(records)).toContain(
		'a run of graph "Unnamed" (not in langgraph.json): name it, compile({ name: "<its langgraph.json id>" })',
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

/** The dry run of a drafted, filled intake.yaml, gbench.json as `changed` left it. */
async function dryRunAfter(
	invocations: string[][],
	changed: (folder: string) => void,
) {
	const { folder, start } = projectWith(invocations);
	changed(folder);
	await start("intake");
	const path = join(folder, "experiments", "intake.yaml");
	writeFileSync(path, filled(readFileSync(path, "utf8")));
	return start("experiments/intake.yaml", { "dry-run": true });
}

test("T69: gbench.json is read from the working copy: untracked under dataVersion 1, HEAD holding none, its cases fit", async () => {
	const dry = await dryRunAfter(
		[invoked("e1", "u1", "1"), invoked("e2", "u2", "1")],
		(folder) => {
			git(folder, "rm", "-q", "--cached", "gbench.json");
			git(folder, "commit", "-qm", "no gbench.json");
			writeFileSync(
				join(folder, "gbench.json"),
				JSON.stringify({ dataVersion: "1" }),
			);
		},
	);
	expect(dry.text).not.toContain("stale");
	expect((dry.data as { cases: string[] }).cases).toEqual(["r1", "r2"]);
});

test("T69: the original's committed gbench.json declaring another dataVersion wins, said; its stale cases are never told to record again as they are", async () => {
	const dry = await dryRunAfter(
		[
			invoked("e1", "u1", "4"),
			invoked("e2", "u2", "4"),
			invoked("e3", "u3", "1"),
		],
		(folder) =>
			writeFileSync(
				join(folder, "gbench.json"),
				JSON.stringify({ dataVersion: "1" }),
			),
	);
	expect(dry.text).toContain(
		`\n  r3: recorded under dataVersion "1", the original declares "4": stale; declare "4" in this checkout's gbench.json and record it again\n`,
	);
	expect(dry.text).toContain(
		`dataVersion "4", the original's committed gbench.json, not this checkout's "1"`,
	);
	expect((dry.data as { cases: string[] }).cases).toEqual(["r1", "r2"]);
});

test("T85: a dataVersion declared the first time: the dry run says the recorded cases before it are stale, and why", async () => {
	const beforeAny = (lines: string[]) => [
		(lines[0] as string).replace(',"dataVersion":"4"', ""),
		...lines.slice(1),
	];
	const dry = await dryRunAfter(
		[
			beforeAny(invoked("e1", "u1")),
			beforeAny(invoked("e2", "u2")),
			invoked("e3", "u3"),
		],
		() => {},
	);
	expect(dry.text).toContain(
		`\n  stale: 2 recorded before dataVersion "4" was declared, never replayed: a store recorded under none is not known to hold what "4" says; record them again\n`,
	);
	expect((dry.data as { cases: string[] }).cases).toEqual(["r3"]);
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
		JSON.stringify({ dataVersion: "4", tags: "./case-tags.mjs" }),
	);
	// a changed program tags every kept entry at its first look
	Recording.tagEntries(records, new Set());
	const listed = await recordVerbWith(Runs.cutRecording)(context, {
		verb: "record",
		args: ["1"],
		flags: {},
		folder,
	});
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
	expect(
		readFileSync(join(folder, "experiments", "intake.yaml"), "utf8"),
	).toContain(
		'agent:\n  see: "Profiles true to documents"\n  work_on: intake\n',
	);
	// PowerShell hands the path over with backslashes
	const typo = await start("experiments\\intak.yaml");
	expect([typo.text, typo.next]).toEqual([
		"no file experiments\\intak.yaml: did you mean experiments/intake.yaml?",
		["gbench start experiments/intake.yaml --dry-run"],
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
	const dryWith = async (from: string, to: string) => {
		writeFileSync(path, text.replace(from, to));
		return (await start("experiments/intake.yaml", { "dry-run": true })).text;
	};
	const served =
		"its name isn't a served graph id; langgraph.json serves intake, application";
	expect(await dryWith("work_on: intake", "work_on: nope")).toContain(
		`work_on: nope: ${served}`,
	);
	const from = await dryWith("from: intake,", "from: nope,");
	expect(from).toContain(`cases › from: nope: ${served}`);
	expect(from).not.toContain("thread:");
	expect(
		await dryWith("from: intake,", "from: intake, tags: [stage:none],"),
	).toContain(
		"cases › tags: none of the 2 recorded cases of intake has stage:none; their tags: none",
	);
	expect(
		await dryWith("from: intake,", "from: intake, balance: color,"),
	).toContain(
		// T131: a balance key no case carries picks across conversations, said, never refused
		"the mix: balance color: no case carries a color tag, picked across conversations",
	);
});

test("V1-14, V2-6, V2-7: start pins the dry run's list and says the pool grew; each setup figure is the last dry run's; a start that replays nothing leaves no experiment", async () => {
	const { folder, records, start, keep, ways, context } = projectWith([
		invoked("e1", "u1"),
		invoked("e2", "u2"),
	]);
	const path = join(folder, "experiments", "intake.yaml");
	await start("intake");
	// the person's agent names another model; one more run is kept before the dry run
	writeFileSync(
		path,
		filled(readFileSync(path, "utf8")).replace(
			"may pay for: [claude-haiku-5-5]",
			"may pay for: [claude-haiku-5-5, claude-sonnet-5]",
		),
	);
	keep([invoked("e3", "u3")]);
	const dry = await start("experiments/intake.yaml", { "dry-run": true });
	expect((dry.data as { cases: string[] }).cases).toEqual(["r1", "r2", "r3"]);
	expect(Overview.of(records).setups?.[0]?.drafted).toMatchObject({
		kept: 3,
		models: ["claude-haiku-5-5", "claude-sonnet-5"],
	});
	keep([invoked("e4", "u4")]);
	setCap(records, 1, "go on", new Date(NOW).toISOString());
	ways.sender = () => ({
		check: async () => {
			throw new ReplayEnded(
				{ kind: "refused" },
				"not replayable: the original's intake has no node intake",
			);
		},
		replay: async () => {
			throw new Error("never sent");
		},
		estimate: () => ({ cost: 0, unpricedModels: [] }),
	});
	const said: string[] = [];
	context.say = (each) => said.push(each);
	const started = await start("experiments/intake.yaml");
	expect(said).toContain(
		"intake · 3 cases chosen of 4 recorded, from 3 of 4 conversations, by the application thread",
	);
	expect(said).toContain("  r1, r2, r3");
	expect(said).toContain(
		"  the pool grew since the dry run: its list is pinned; 1 case more would be chosen now, in another experiment",
	);
	expect(started.text).toBe(
		"not replayable: the original's intake has no node intake",
	);
	expect(records.experiments.list()).toEqual([]);
	expect(Overview.of(records).setups?.[0]?.done).toBe(4);
});

test("T24b V1-30: a graph's name cut short gets did-you-mean and its line; work_on and from both wrong, both told", async () => {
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
		filled(readFileSync(path, "utf8"))
			.replace("work_on: intake", "work_on: intakx")
			.replace("from: intake,", "from: intakx,"),
	);
	const dry = await start("experiments/intake.yaml", { "dry-run": true });
	expect(dry.text).toContain(
		"work_on: intakx: its name isn't a served graph id: did you mean intake?",
	);
	expect(dry.text).toContain(
		"cases › from: intakx: its name isn't a served graph id: did you mean intake?",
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
		startVerbOf({})({ ...context, callerFolder: below }, {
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
	expect(drafted.next).toEqual([
		"gbench start ../../experiments/intake.yaml --dry-run",
	]);
	expect(existsSync(join(folder, "experiments", "intake.yaml"))).toBe(true);
	expect((await startBelow("intake")).text).toBe(
		"../../experiments/intake.yaml is there already: not drafted again",
	);
	const fromRoot = await startBelow("experiments/intake.yaml", {
		"dry-run": true,
	});
	expect(fromRoot.text.split("\n")[0]).toBe(
		"experiments/intake.yaml is not there from your folder: took ../../experiments/intake.yaml, from the project root",
	);
	expect(fromRoot.next).toContain(
		"gbench start ../../experiments/intake.yaml --dry-run",
	);
	expect((await startBelow("experiments/intak.yaml")).text).toBe(
		"no file experiments/intak.yaml: did you mean ../../experiments/intake.yaml?",
	);
});

test("T70: --dry-run runs a whole graph's reader on every recorded case, its store with the run's own calls; one that gives nothing is told by count", async () => {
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
	const { folder, records, start } = projectWith(
		[1, 2, 3, 4, 5, 6].map((n) =>
			invoked(`e${n}`, `u${n}`, "4", [wrote(`e${n}`)]),
		),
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
	const dry = await start("experiments/intake.yaml", { "dry-run": true });
	expect(dry.exit).toBe(EXIT.done);
	expect(dry.text).toContain(
		"reader probe gives nothing on 6 of 6 as recorded: r1, r2, r3, r4, r5, r6 (reader probe answered null, expected a text or { leftOut }); final state checked on replays only (the original's first 2, start stopping there if it gives nothing on them)",
	);
	const calls = readFileSync(given, "utf8").trim().split("\n");
	expect(calls).toHaveLength(6);
	expect(JSON.parse(calls[0] ?? "")).toEqual([
		{
			namespace: ["profiles"],
			key: "e1",
			change: "add",
			after: { skills: [] },
		},
	]);
});

test("T70b: a whole graph's reader that gives nothing on the original's first 2 replays stops start there: nothing more sent, the spend kept", async () => {
	const { folder, records, start, ways } = projectWith(
		[1, 2, 3, 4, 5, 6].map((n) => invoked(`e${n}`, `u${n}`)),
	);
	await start("intake");
	const path = join(folder, "experiments", "intake.yaml");
	writeFileSync(path, `${filled(readFileSync(path, "utf8"))}  read: nothing\n`);
	const readers = join(records.project.recordsFolder, "readers");
	mkdirSync(readers, { recursive: true });
	writeFileSync(join(readers, "nothing.mjs"), "export default () => null;");
	const dry = await start("experiments/intake.yaml", { "dry-run": true });
	expect(dry.exit).toBe(EXIT.done);
	setCap(records, 5, "go on", new Date(NOW).toISOString());
	const sent: string[] = [];
	ways.sender = () => ({
		check: async (_, version) => ({ version }) as never,
		replay: async (_, found, id) => {
			sent.push(id);
			return {
				id,
				caseName: found.name,
				version: id.split("/")[2] as string,
				commit: "",
				nodes: [{ node: "read", output: "a profile" }],
				sources: found.input,
				calls: [],
				cost: 0.01,
				cache: { read: 0, write: 0 },
				ms: 1,
			};
		},
		estimate: () => ({ cost: 0.01, unpricedModels: [] }),
	});
	const started = await start("experiments/intake.yaml");
	expect([started.text, started.next]).toEqual([
		"reader nothing gives nothing on the original's first 2 replays: fix it; nothing more sent",
		["gbench start experiments/intake.yaml"],
	]);
	expect(sent).toHaveLength(2);
	const [experiment] = records.experiments.list();
	expect(records.experiments.held(experiment?.n ?? 0)).toHaveLength(2);
	expect(spendingOf(records)?.spent.experiments).toBeCloseTo(0.02);
	// the same line again sends nothing more while the reader still gives nothing
	expect((await start("experiments/intake.yaml")).text).toBe(started.text);
	expect(sent).toHaveLength(2);
});

test("T131: a case-tags script changed is re-tagged by the next dry run, said: re-tagged N cases (case-tags changed)", async () => {
	const { folder, records, start } = projectWith([
		invoked("e1", "u1"),
		invoked("e2", "u2"),
	]);
	const tagsWith = (body: string) =>
		writeFileSync(join(folder, "case-tags.mjs"), `export default ${body};`);
	tagsWith('() => ["lang:en"]');
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ dataVersion: "4", tags: "./case-tags.mjs" }),
	);
	Recording.tagEntries(records, new Set());
	await start("intake");
	const path = join(folder, "experiments", "intake.yaml");
	writeFileSync(path, filled(readFileSync(path, "utf8")));
	const dry = () => start("experiments/intake.yaml", { "dry-run": true });
	expect((await dry()).text).not.toContain("re-tagged");
	// the same size, another content: the script's bytes decide, never its time
	tagsWith('() => ["lang:fr"]');
	const again = (await dry()).text;
	expect(again).toContain("\n  re-tagged 2 cases (case-tags changed)");
	expect(records.entries.kept().map((each) => each.tags)).toEqual([
		["lang:fr"],
		["lang:fr"],
	]);
	expect((await dry()).text).not.toContain("re-tagged");
});

test("T131: with no balance tag, at most picks across conversations before a second of one; said so", async () => {
	const onThread = (lines: string[], thread: string) =>
		lines.map((each, at) =>
			at === 0 ? JSON.stringify({ ...JSON.parse(each), thread }) : each,
		);
	const { folder, start } = projectWith([
		onThread(invoked("e1", "u1"), "t1"),
		onThread(invoked("e2", "u2"), "t1"),
		onThread(invoked("e3", "u3"), "t1"),
		onThread(invoked("e4", "u4"), "t2"),
		onThread(invoked("e5", "u5"), "t2"),
		onThread(invoked("e6", "u6"), "t3"),
	]);
	await start("intake");
	const path = join(folder, "experiments", "intake.yaml");
	const text = filled(readFileSync(path, "utf8"));
	const dryWith = async (cases: string) => {
		writeFileSync(path, text.replace(/cases: \{[^}]*\}/, cases));
		return (await start("experiments/intake.yaml", { "dry-run": true })).text;
	};
	const across = await dryWith("cases: { from: intake, at most: 3 }");
	const [, chosen] = /\n {2}(r\d+, r\d+, r\d+)\n/.exec(across) ?? [];
	const threadOf = (name: string) =>
		Number(name.slice(1)) <= 3
			? "t1"
			: Number(name.slice(1)) <= 5
				? "t2"
				: "t3";
	expect(new Set((chosen ?? "").split(", ").map(threadOf))).toEqual(
		new Set(["t1", "t2", "t3"]),
	);
	expect(across).toContain("picked across conversations");
	// T131 reopened: the key the cases were grouped by is named
	expect(across).toContain(
		"intake · 3 cases chosen of 6 recorded, from 3 of 3 conversations, by the application thread",
	);
	// PK-1: a cap below the conversations says how many it leaves out, and the at most that takes one of each
	expect(await dryWith("cases: { from: intake, at most: 2 }")).toContain(
		"intake · 2 cases chosen of 6 recorded, from 2 of 3 conversations, by the application thread\n  r1, r4\n  the mix: picked across conversations\n  the original",
	);
	expect(await dryWith("cases: { from: intake, at most: 2 }")).toContain(
		"  at most: 2 leaves 1 of 3 conversations out; at most: 3 takes one of each\n",
	);
	// a balance key no case carries: picked across conversations, said, never refused
	const unusable = await dryWith(
		"cases: { from: intake, balance: domain, at most: 3 }",
	);
	expect(unusable).toContain(
		"balance domain: no case carries a domain tag, picked across conversations",
	);
});

test("T131 reopened: a re-tag the bench's own read made before the dry run is still said by it, once", async () => {
	const { folder, records, start } = projectWith([
		invoked("e1", "u1"),
		invoked("e2", "u2"),
	]);
	const tagsWith = (body: string) =>
		writeFileSync(join(folder, "case-tags.mjs"), `export default ${body};`);
	tagsWith('() => ["lang:en"]');
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ dataVersion: "4", tags: "./case-tags.mjs" }),
	);
	Recording.tagEntries(records, new Set());
	await start("intake");
	const path = join(folder, "experiments", "intake.yaml");
	writeFileSync(path, filled(readFileSync(path, "utf8")));
	tagsWith('() => ["lang:fr"]');
	// the instance's own tick saw the script change first
	await Bun.sleep(5_100);
	Recording.tagEntries(records, new Set());
	expect(records.entries.kept().map((each) => each.tags)).toEqual([
		["lang:fr"],
		["lang:fr"],
	]);
	const dry = () => start("experiments/intake.yaml", { "dry-run": true });
	expect((await dry()).text).toContain(
		"\n  re-tagged 2 cases (case-tags changed)",
	);
	expect((await dry()).text).not.toContain("re-tagged");
}, 30_000);

test("V5-7: a tags script changed with its balance key is said re-tagged by the next dry run, once", async () => {
	const { folder, records, start } = projectWith([
		invoked("e1", "u1"),
		invoked("e2", "u2"),
		invoked("e3", "u1"),
	]);
	const tagsUnder = (key: string) =>
		writeFileSync(
			join(folder, "case-tags.mjs"),
			`export default ({ input }) => ["${key}:" + input.userId];`,
		);
	tagsUnder("user");
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ dataVersion: "4", tags: "./case-tags.mjs" }),
	);
	Recording.tagEntries(records, new Set());
	await start("intake");
	const path = join(folder, "experiments", "intake.yaml");
	const text = filled(readFileSync(path, "utf8"));
	const dryBalancedBy = async (key: string) => {
		writeFileSync(
			path,
			text.replace(
				/cases: \{[^}]*\}/,
				`cases: { from: intake, balance: ${key}, at most: 24 }`,
			),
		);
		return (await start("experiments/intake.yaml", { "dry-run": true })).text;
	};
	expect(await dryBalancedBy("user")).not.toContain("re-tagged");
	tagsUnder("who");
	const retagged = await dryBalancedBy("who");
	expect(retagged).toContain("with who:u1");
	// V5-7 minor: said beside the mix it changed, never after the questions where a cut answer loses it
	expect(retagged).toMatch(
		/\n {2}the mix: [^\n]*\n {2}re-tagged 3 cases \(case-tags changed\)\n/,
	);
	expect(await dryBalancedBy("who")).not.toContain("re-tagged");
});

test("V5-7 minor: a dry run refused after a tags script changed keeps the re-tag for the next answer that says it", async () => {
	const { folder, records, start } = projectWith([
		invoked("e1", "u1"),
		invoked("e2", "u2"),
	]);
	const tagsWith = (body: string) =>
		writeFileSync(join(folder, "case-tags.mjs"), `export default ${body};`);
	tagsWith('() => ["lang:en"]');
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ dataVersion: "4", tags: "./case-tags.mjs" }),
	);
	Recording.tagEntries(records, new Set());
	await start("intake");
	const dry = () => start("experiments/intake.yaml", { "dry-run": true });
	tagsWith('() => ["lang:fr"]');
	// the draft's placeholders refuse it
	const refused = await dry();
	expect(refused.exit).toBe(EXIT.refused);
	expect(refused.text).not.toContain("re-tagged");
	const path = join(folder, "experiments", "intake.yaml");
	writeFileSync(path, filled(readFileSync(path, "utf8")));
	expect((await dry()).text).toContain(
		"\n  re-tagged 2 cases (case-tags changed)",
	);
	expect((await dry()).text).not.toContain("re-tagged");
});
