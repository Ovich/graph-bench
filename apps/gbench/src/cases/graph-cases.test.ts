// A whole graph's runs taken as cases (store-capture §3a, §6): what a replay won't reproduce said, each case kept with its
// seed, so a purged run leaves it whole.
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Calls } from "../calls";
import { folderWith, NOW } from "../calls/capture-fixture-files";
import { seedMissLines } from "../capture";
import { Recording } from "../recording";
import type { CaseRecord, Records } from "../records";
import { setupOf } from "../records/recorded-fixture";
import { Runs, showVerb } from "../runs";
import { Cases, earlierRunsLeftOut, runAsCase } from ".";
import { everyRunAsCase } from "./graph-cases.fixture";

/** An experiment on the whole graph whose list these cases are, each filled. */
function listedIn(records: Records, cases: readonly CaseRecord[]) {
	for (const { added: _added, ...made } of cases) records.cases.fill(made);
	const { file, ...setup } = setupOf();
	const read = {
		...file.read,
		workOn: { graph: "intake" },
		cases: Object.fromEntries(cases.map(({ name }) => [name, {}])),
	};
	return records.experiments.add("offer?", {
		...setup,
		file: { ...file, read },
	});
}

const line = (fields: object) =>
	JSON.stringify({ t: NOW - 1000, pid: 5, ...fields });

/** One invocation of intake: its input, the document it read. */
const invoked = (entry: string, userId: string) => [
	line({
		type: "invoke",
		entry,
		root_run_id: entry,
		graph: "intake",
		input: { userId, documentId: "d1" },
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
	line({
		type: "store",
		entry,
		node: "read",
		step: 1,
		seq: 1,
		op: "get",
		namespace: ["documents", userId],
		key: "d1",
		result: {
			namespace: ["documents", userId],
			key: "d1",
			value: { text: userId },
		},
	}),
];

/** The hook's lines read in, as from the process `pid`'s file. */
function readIn(
	made: ReturnType<typeof folderWith>,
	invocations: string[][],
	pid = 5,
) {
	writeFileSync(made.file(pid), `${invocations.flat().join("\n")}\n`);
	Calls.captured.readNow(made.records, {
		...made.intake,
		keptCall: (call: Parameters<typeof Runs.keepAppRun>[2]) =>
			Runs.keepAppRun(made.records, made.folder, call, false),
		rootsClosed: (closings: Parameters<typeof Runs.closeEntryRuns>[1]) =>
			Runs.closeEntryRuns(made.records, closings),
		keptEntry: (invoke: Parameters<typeof Runs.keepEntry>[2]) =>
			Runs.keepEntry(made.records, made.folder, invoke),
	});
}

function poolWith(
	invocations: string[][],
	tags: Record<string, string[]> = {},
) {
	const made = folderWith();
	made.records.recordings.start();
	readIn(made, invocations);
	for (const [entry, held] of Object.entries(tags))
		made.records.entries.setTags(entry, held, "h", { program: "p", rule: 2 });
	return made;
}

test("every run can fill a case, two on the same input counted twice; the oldest first", () => {
	const { records, folder } = poolWith([
		invoked("e1", "u1"),
		invoked("e2", "u1"),
		invoked("e3", "u3"),
	]);
	expect(records.poolOf("intake").map((entry) => entry.case)).toEqual([
		"r1",
		"r2",
		"r3",
	]);
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({ graphs: { intake: "./a.ts:graph" } }),
	);
	expect(Recording.poolBriefLines(records)).toEqual([
		"pool intake: 3 recorded (3 app)",
	]);
});

test("a graph called once, no thread to it: each input is a case of its own, counted one by one (runs-cases-waves, rule 3)", () => {
	const { records } = poolWith(
		["e1", "e2", "e3"].map((entry, at) => invoked(entry, `u${at}`)),
	);
	const { cases } = everyRunAsCase(records, "intake");
	expect(Cases.countedOf(cases)).toEqual({ count: 3, threads: 3 });
});

test("16: a case is kept with its input and seed: the run purged, the case is whole", () => {
	const { records } = poolWith([invoked("e1", "u1")]);
	const { cases } = everyRunAsCase(records, "intake");
	const [pinned] = cases;
	const { n } = listedIn(records, cases);
	expect(pinned?.seed).toEqual({
		namespaces: [["documents", "u1"]],
		items: [
			{ namespace: ["documents", "u1"], key: "d1", value: { text: "u1" } },
		],
	});
	records.deleteRuns([{ graphId: "intake", name: "r1", runId: "e1" }]);
	expect(records.runs.get({ graphId: "intake", name: "r1" })).toBeUndefined();
	expect(records.cases.get(n, pinned?.name as string)).toMatchObject({
		input: { userId: "u1", documentId: "d1" },
		seed: pinned?.seed,
	});
});

/** intake on `thread`, reading the offer it keeps under its own thread: the same input and the same offer each time. */
const onThread = (entry: string, thread: string, t: number) => [
	line({
		type: "invoke",
		t,
		entry,
		root_run_id: entry,
		thread,
		graph: "intake",
		input: { userId: "u1" },
		configurable: {},
	}),
	line({
		type: "item",
		hash: `h-${thread}`,
		namespace: ["profile", "thread", thread],
		key: "offer",
		value: { price: 3 },
	}),
	line({
		type: "snapshot",
		t,
		entry,
		namespace: ["profile", "thread", thread],
		items: [`h-${thread}`],
	}),
];

test("a run after others on its thread keeps the state they left, its replay's start; where none was recorded, the case says it", () => {
	const { records } = poolWith([
		onThread("e1", "T1", NOW - 3000),
		onThread("e2", "T1", NOW - 2000),
		onThread("e3", "T2", NOW - 1000),
	]);
	const alone = everyRunAsCase(records, "intake").cases;
	const [, second] = alone;
	expect(alone.map(({ threadBefore }) => threadBefore)).toEqual([
		undefined,
		undefined,
		undefined,
	]);
	expect(earlierRunsLeftOut(records, alone)).toEqual([
		`${second?.name}: the earlier run of its thread is not in the replay: it starts on an empty thread, with what its input holds`,
	]);

	const state = (name: string, step: number, source: string, own: object) =>
		records.state.addCheckpoint(
			{ graphId: "intake", name },
			{
				namespace: "",
				checkpointId: `${name}:${step}`,
				step,
				source,
				next: [],
				values: { offers: [3] },
				createdAt: "2026-12-21T10:00:00Z",
				...own,
			},
		);
	state("r1", 1, "loop", {});
	records.state.addTaskInput(
		{ graphId: "intake", name: "r1" },
		{ taskId: "t1", namespace: "", node: "read", step: 1, input: {} },
	);
	// as a JS server's stream gives it, then as the thread's history does
	state("r2", 2, "input", { checkpointId: "#2", values: {} });
	state("r2", 2, "input", { parentId: "r1:1" });
	const { cases } = everyRunAsCase(records, "intake");
	const { n } = listedIn(records, cases);
	const kept = records.cases.get(n, second?.name as string);
	expect(kept?.threadBefore).toEqual({
		values: { offers: [3] },
		asNode: "read",
	});
	expect(earlierRunsLeftOut(records, cases)).toEqual([]);
});

test("T94 #1: partial snapshots of one namespace union their items, never listed as covered; an old whole snapshot still is; an undeclared search told by start", () => {
	const item = (hash: string, namespace: string[], key: string) =>
		line({ type: "item", hash, namespace, key, value: { key } });
	const { records } = poolWith([
		[
			line({
				type: "invoke",
				entry: "e1",
				root_run_id: "e1",
				graph: "intake",
				input: { userId: "u1" },
				configurable: {},
			}),
			item("h-note", ["profile", "u1"], "note"),
			item("h-other", ["profile", "u1"], "other"),
			item("h-doc", ["documents", "u1"], "d1"),
			// two gets in one namespace, each taking only its item
			...["h-note", "h-other"].map((hash) =>
				line({
					type: "snapshot",
					entry: "e1",
					namespace: ["profile", "u1"],
					items: [hash],
					partial: true,
				}),
			),
			// a line of an older hook: no partial, the namespace taken whole
			line({
				type: "snapshot",
				entry: "e1",
				namespace: ["documents", "u1"],
				items: ["h-doc"],
			}),
			line({
				type: "store",
				entry: "e1",
				node: "read",
				step: 1,
				seq: 1,
				op: "search",
				namespace: ["profiles"],
				limit: 2,
				result: [],
			}),
		],
	]);
	const entry = records.entries.get("e1");
	const seed = records.entries.seedOf(entry as NonNullable<typeof entry>);
	expect(seed.namespaces).toEqual([["documents", "u1"]]);
	expect(seed.items.map(({ key }) => key).sort()).toEqual([
		"d1",
		"note",
		"other",
	]);
	const found = everyRunAsCase(records, "intake");
	expect(found.told).toContain(
		`a version's search on ["profiles"] may need items the original never read: declare it under store.seed (${found.cases[0]?.name})`,
	);
});

test("V8-5: a search under a prefix gbench.json declares now, recorded before it was, is told to record again, never to declare it", () => {
	const made = poolWith([
		[
			line({
				type: "invoke",
				entry: "e1",
				root_run_id: "e1",
				graph: "intake",
				input: { userId: "u1" },
				configurable: {},
			}),
			line({
				type: "store",
				entry: "e1",
				node: "read",
				step: 1,
				seq: 1,
				op: "search",
				namespace: ["documents"],
				limit: 2,
				result: [],
			}),
		],
	]);
	const undeclared = everyRunAsCase(made.records, "intake");
	const name = undeclared.cases[0]?.name;
	expect(undeclared.told).toContain(
		`a version's search on ["documents"] may need items the original never read: declare it under store.seed (${name})`,
	);
	writeFileSync(
		join(made.folder, "gbench.json"),
		JSON.stringify({ store: { seed: [["documents"]] } }),
	);
	const declared = everyRunAsCase(made.records, "intake");
	expect(declared.told.join("\n")).not.toContain("declare it under store.seed");
	expect(declared.told).toContain(
		`a version's search on ["documents"] may need items the original never read: store.seed declares it since this was recorded; record it again to seed it (${name})`,
	);
});

test("T101: a declared prefix the store could not list is said by start: only touched keys are seeded", () => {
	const unlistable = `store.seed ["documents","{userId}"]: this store can't list, so only touched keys are seeded`;
	const made = folderWith();
	writeFileSync(
		join(made.folder, "gbench.json"),
		JSON.stringify({ store: { seed: [["documents", "{userId}"]] } }),
	);
	made.records.recordings.start();
	readIn(made, [
		invoked("e1", "u1"),
		[
			line({
				type: "status",
				phase: "seed_unlistable",
				namespace: ["documents", "u1"],
				reason: unlistable,
				error:
					"Error: the store serves no search on the namespace documents/u1",
			}),
		],
	]);
	const found = everyRunAsCase(made.records, "intake");
	expect(found.told).toContain(
		`${unlistable} (see the skill's replayable-graphs.md)`,
	);
});

test("T113: the configurable keys left out at capture are named by start and by show --store, never their values", async () => {
	const [invoke, ...rest] = invoked("e1", "u1");
	const leftOut = line({
		...JSON.parse(invoke as string),
		configurable: { llm: { key: "<redacted>" } },
		secretShaped: ["configurable.apiKey", "configurable.llm.key"],
	});
	const made = poolWith([[leftOut, ...rest]]);
	const said =
		"configurable: 2 keys left out at capture (secret-shaped): apiKey, llm.key; a replay sends it without them";
	expect(everyRunAsCase(made.records, "intake").told).toContain(`${said} (r1)`);
	const shown = await showVerb(
		{
			records: made.records,
			folder: made.folder,
			clock: () => new Date(),
		} as never,
		{
			verb: "show",
			args: ["intake/r1"],
			flags: { store: true },
			folder: made.folder,
		},
	);
	expect(shown.text).toContain(said);
});

test("T124 (c1v1-7): a declared scope a run's seed holds nothing under is said by start and the pool line: in how many runs", () => {
	const declared = ["profile", "thread", "{configurable.thread_id}"];
	const made = folderWith();
	writeFileSync(
		join(made.folder, "gbench.json"),
		JSON.stringify({ store: { seed: [declared] } }),
	);
	made.records.recordings.start();
	// two runs, neither reading under ["profile","thread"]: the scope gave their seeds nothing
	readIn(made, [invoked("e1", "u1"), invoked("e2", "u2")]);
	const said = `store.seed ${JSON.stringify(declared)}: resolved to nothing in 2 of 2 runs (they read nothing under it)`;
	const found = everyRunAsCase(made.records, "intake");
	expect(found.told).toContain(said);
	expect(
		seedMissLines(
			made.records,
			["e1", "e2"].flatMap((entry) => made.records.entries.get(entry) ?? []),
		),
	).toContain(said);
});

test("m1: a run that read under the declared scope is never counted as one it resolved to nothing in", () => {
	const declared = ["profile", "thread", "{configurable.thread_id}"];
	const made = folderWith();
	writeFileSync(
		join(made.folder, "gbench.json"),
		JSON.stringify({ store: { seed: [declared] } }),
	);
	made.records.recordings.start();
	const offer = {
		namespace: ["profile", "thread", "t1"],
		key: "offer",
		value: { role: "lead" },
	};
	// e1 reads its thread's offer (call 2), its seed holding nothing there; e2 reads nothing under the scope
	readIn(made, [
		[
			...invoked("e1", "u1"),
			line({
				type: "store",
				entry: "e1",
				node: "read",
				step: 1,
				seq: 2,
				op: "get",
				namespace: offer.namespace,
				key: "offer",
				result: offer,
			}),
		],
		invoked("e2", "u2"),
	]);
	expect(
		seedMissLines(
			made.records,
			["e1", "e2"].flatMap((entry) => made.records.entries.get(entry) ?? []),
		),
	).toContain(
		`store.seed ${JSON.stringify(declared)}: resolved to nothing in 1 of 2 runs (they read nothing under it)`,
	);
});

test("T124: show --store on a Python graph's run says the store hook is Node's only, never that it ran without the hook", async () => {
	const made = folderWith();
	writeFileSync(
		join(made.folder, "langgraph.json"),
		JSON.stringify({ graphs: { agent_py: "./src/agent.py:graph" } }),
	);
	made.records.runs.create({
		graphId: "agent_py",
		name: "r1",
		runId: "py-run-1",
		threadId: "t",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
	});
	const shown = await showVerb(
		{
			records: made.records,
			folder: made.folder,
			clock: () => new Date(),
		} as never,
		{
			verb: "show",
			args: ["agent_py/r1"],
			flags: { store: true },
			folder: made.folder,
		},
	);
	expect(shown.text).toContain(
		"agent_py/r1 has no store calls kept: the store hook captures Node graphs only, and agent_py is Python",
	);
});

/** The client's shape (T131 reopened): application roots on 12 threads, each calling profile_reading 11 times from a
 * node; the nested line carries its own thread, an empty configurable, root_run_id and parentEntry; 4 domains, a CV each
 * domain read alike. */
function appRecorded() {
	const lines: string[][] = [];
	const tags: Record<string, string[]> = {};
	for (let app = 0; app < 12; app++) {
		const root = `a${app}`;
		const thread = `thread-${app}`;
		const domain = ["hotel", "nurse", "it", "warehouse"][app % 4] as string;
		lines.push([
			line({
				type: "invoke",
				entry: root,
				root_run_id: root,
				thread,
				graph: "application",
				input: { applicationId: app },
				configurable: {},
			}),
		]);
		for (let call = 0; call < 11; call++) {
			const entry = `p${app}-${call}`;
			tags[entry] = [`domain:${domain}`];
			lines.push([
				line({
					type: "invoke",
					entry,
					root_run_id: root,
					parentEntry: root,
					thread,
					graph: "profile_reading",
					input: { domain, section: call, applicant: app },
					configurable: {},
				}),
				line({
					type: "item",
					hash: `h-${domain}`,
					namespace: ["cv", domain],
					key: "cv",
					value: { text: domain },
				}),
				line({
					type: "snapshot",
					entry,
					namespace: ["cv", domain],
					items: [`h-${domain}`],
				}),
			]);
		}
	}
	return poolWith(lines, tags);
}

test("T131 reopened: 132 nested cases of 12 application threads count as 12, each on its application's thread", () => {
	const { records } = appRecorded();
	const { cases } = everyRunAsCase(records, "profile_reading");
	expect(Cases.countedOf(cases)).toEqual({ count: 132, threads: 12 });
	expect(new Set(cases.map(({ thread }) => thread)).size).toBe(12);
}, 30_000);

test("T137: a function dropped from the input is said first, a likely blocker: a replay can't call it", () => {
	const withFunction = (entry: string, userId: string) => {
		const [invoke, ...rest] = invoked(entry, userId);
		return [
			JSON.stringify({
				...JSON.parse(invoke as string),
				dropped: ["input.handed.frame.endWith", "input.at"],
				droppedKinds: {
					"input.handed.frame.endWith": "function",
					"input.at": "class instance",
				},
			}),
			...rest,
		];
	};
	const { records } = poolWith([
		withFunction("e1", "u1"),
		withFunction("e2", "u2"),
	]);
	const { told } = everyRunAsCase(records, "intake");
	expect(told[0]).toBe(
		"likely blocker: input.handed.frame.endWith was a function: a replay can't call it; pass data instead (see the skill's replayable-graphs.md) (r1, r2)",
	);
});

test("T139: a case pinned from a run that gave a recursion limit carries it, kept with the case", () => {
	const [invoke, ...rest] = invoked("e1", "u1");
	const { records } = poolWith([
		[
			JSON.stringify({
				...JSON.parse(invoke as string),
				recursionLimit: 60,
			}),
			...rest,
		],
		invoked("e2", "u2"),
	]);
	const { cases } = everyRunAsCase(records, "intake");
	const limits = Object.fromEntries(
		cases.map((each) => [
			each.input && (each.input as { userId: string }).userId,
			each.recursionLimit,
		]),
	);
	expect(limits).toEqual({ u1: 60, u2: undefined });
	const { n } = listedIn(records, cases);
	const pinned = cases.find((each) => each.recursionLimit === 60);
	expect(records.cases.get(n, pinned?.name as string)?.recursionLimit).toBe(60);
});

/** intake on `userId`, the store used as an RPC: its node puts the change, the app outside writes the outcome beside it,
 * its next get reads both; or, with `ownPut` false, a read of what another writer changed, the run never having put it. */
const outcomeReadBack = (entry: string, userId: string, ownPut = true) => {
	const namespace = ["profile_changes", userId];
	const [invoke] = invoked(entry, userId);
	return [
		invoke as string,
		...(ownPut
			? [
					line({
						type: "store",
						entry,
						node: "propose",
						step: 1,
						seq: 1,
						op: "put",
						namespace,
						key: "c1",
						value: { change: "title" },
					}),
				]
			: []),
		line({
			type: "store",
			entry,
			node: "apply",
			step: 2,
			seq: 2,
			op: "get",
			namespace,
			key: "c1",
			result: {
				namespace,
				key: "c1",
				value: { change: "title", outcome: "ok" },
			},
		}),
		line({
			type: "not_hermetic",
			entry,
			node: "apply",
			step: 2,
			op: "get",
			namespace,
			key: "c1",
		}),
	];
};

test("T138: a not-hermetic case names its namespace and the shape: a get after the run's own put read what the app wrote", () => {
	const { records } = poolWith([
		outcomeReadBack("e1", "u1"),
		outcomeReadBack("e2", "u2", false),
	]);
	const { told } = everyRunAsCase(records, "intake");
	expect(told).toContain(
		"not hermetic: store namespace [\"profile_changes\",\"u1\"]: a get after the run's own put read a value the run didn't write (written outside the graph); a replay can't reproduce it. Keep the outcome under its own key (see the skill's replayable-graphs.md) (r1)",
	);
	expect(told).toContain(
		'not hermetic: store namespace ["profile_changes","u2"]: a get read a value another writer changed during the run; its replay may read otherwise (see the skill\'s replayable-graphs.md) (r2)',
	);
});

test("a tags program that names only the first turns: each thread counts once, its name on every run of it, whatever later ones are named", () => {
	const turn = (thread: string, at: number) =>
		invoked(`${thread}-${at}`, `${thread}-${at}`).map((text) => {
			const said = JSON.parse(text);
			return said.type === "invoke"
				? JSON.stringify({ ...said, thread, t: NOW - 10_000 + at })
				: text;
		});
	const people = ["ana", "ben", "cleo"];
	const { records } = poolWith(
		people.flatMap((person) => [1, 2, 3].map((at) => turn(person, at))),
		{
			"ana-1": ["group:Ana"],
			"ben-1": ["group:Ben"],
			// named late, and named twice: the first name in the order of the turns
			"cleo-2": ["group:Cleo"],
			"cleo-3": ["group:somebody else"],
		},
	);
	const { cases } = everyRunAsCase(records, "intake");
	expect(cases.map(({ thread, group }) => [thread, group])).toEqual(
		cases.map(({ thread = "" }) => [
			thread,
			`${thread[0]?.toUpperCase()}${thread.slice(1)}`,
		]),
	);
	expect(Cases.countedOf(cases)).toEqual({ count: 9, threads: 3 });
});

/** An app's run of `read` alone, called with `given`, taken as a case of the step and of the whole graph. */
function casesOfAppRun(given: object) {
	const [invoke, ...rest] = invoked("e1", "u1");
	const called = { ...JSON.parse(invoke as string), input: given };
	called.configurable = { user: 7 };
	const { records, folder } = poolWith([[JSON.stringify(called), ...rest]]);
	const run = { graphId: "intake", name: "r1" };
	records.state.addCheckpoint(run, {
		...{ namespace: "", checkpointId: "c0", step: 0, next: ["read"] },
		...{ values: given, createdAt: new Date(NOW).toISOString() },
	});
	const task = { namespace: "", node: "read", taskId: "t1", step: 1 };
	records.state.addTaskInput(run, { ...task, input: {} });
	records.calls.add(run, {
		...{ kind: "model", n: 1, node: "read", path: ["read"], step: 1 },
		...{ state: "ended", source: "live" },
	});
	const [row] = records.runs.list({ graphId: "intake", limit: 1 });
	if (!row) throw new Error("no run recorded");
	return [{ graph: "intake", step: "read" }, { graph: "intake" }].map((of) =>
		runAsCase(records, folder, of, row),
	);
}

test("a step's case from an app's run takes the configurable the app called it with", () => {
	const made = { sourceRun: "r1", configurable: { user: 7 } };
	expect(casesOfAppRun({ userId: "u1" })).toMatchObject([{ made }, { made }]);
});

test("a run the capture took a secret out of is no case, of a step or the whole graph, the field named", () => {
	const refused = (words: string) => {
		const why = `the app's capture took a secret out of ${words}: not replayed without it`;
		return [{ why }, { why }];
	};
	const secret = "<redacted>";
	expect(casesOfAppRun({ userId: "u1", apiKey: secret })).toEqual(
		refused("input.apiKey"),
	);
	expect(
		casesOfAppRun({ notes: [{ said: "hi" }, { said: secret }], key: secret }),
	).toEqual(refused("input.notes[1].said and 1 more"));
});
