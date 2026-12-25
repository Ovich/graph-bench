// A whole graph's cases from its pool (store-capture §3a, §6; spec tests 12, 15, 16): chosen by from and tags, what is
// missing said, the chosen pinned with their seed so a purged run
// leaves them whole.
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Calls } from "../calls";
import { folderWith, NOW } from "../calls/capture-fixture-files";
import { seedMissLines } from "../capture";
import { Records } from "../records";
import { setupOf } from "../records/recorded-fixture";
import { Runs, showVerb } from "../runs";
import { addressesWithNoRun, Cases, drawOrder } from ".";
import { wholePool } from "./pool.fixture";
import { recordedCases } from "./recorded-cases";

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

test("15: tags filter; each recorded case is there, the oldest first; an address that names nothing recorded says what there is", () => {
	const { records } = poolWith(
		["e1", "e2", "e3", "e4", "e5"].map((entry, at) => invoked(entry, `u${at}`)),
		{
			e1: ["domain:shop", "stage:early"],
			e2: ["domain:shop", "stage:early"],
			e3: ["domain:shop", "stage:early"],
			e4: ["domain:shop", "stage:full"],
			e5: ["domain:bank", "stage:full"],
		},
	);
	const found = wholePool(records, "intake", {
		from: "intake",
		tags: ["domain:shop"],
	});
	expect(found.listed.map(({ run }) => run)).toEqual(["r1", "r2", "r3", "r4"]);
	expect(
		addressesWithNoRun(records, "intake", { from: "recording:9" }),
	).toEqual([
		"recording:9 holds no run of intake",
		"its recordings: recording:1",
	]);
	expect(
		wholePool(records, "intake", {
			from: ["intake/r2", "intake/r5"],
		}).listed.map(({ run }) => run),
	).toEqual(["r2", "r5"]);
});

test("15: the same input on the same seed is one entry, the newest kept; the oldest first", () => {
	const { records } = poolWith([
		invoked("e1", "u1"),
		invoked("e2", "u1"),
		invoked("e3", "u3"),
	]);
	expect(wholePool(records, "intake").listed.map(({ run }) => run)).toEqual([
		"r2",
		"r3",
	]);
});

test("a graph called once, no thread to it: each input is a case of its own, drawn one by one (runs-cases-waves, rule 3)", () => {
	const { records } = poolWith(
		["e1", "e2", "e3"].map((entry, at) => invoked(entry, `u${at}`)),
	);
	const { listed } = wholePool(records, "intake");
	expect(new Set(listed.map(({ conversation }) => conversation)).size).toBe(3);
	const drawn = drawOrder(records, listed, { first: [] });
	expect(drawn.toSorted()).toEqual(listed.map(({ name }) => name).toSorted());
	const [, second = ""] = drawn;
	expect(drawOrder(records, listed, { first: [], drawn: [second] })[0]).toBe(
		second,
	);
});

test("16: a chosen case is pinned with its input and seed: the run purged, the case is whole", () => {
	const { records } = poolWith([invoked("e1", "u1")]);
	const { cases } = wholePool(records, "intake");
	Cases.pinned(records, cases);
	const [pinned] = cases;
	expect(pinned?.seed).toEqual({
		namespaces: [["documents", "u1"]],
		items: [
			{ namespace: ["documents", "u1"], key: "d1", value: { text: "u1" } },
		],
	});
	const recording = records.recordings.current()?.id as number;
	records.recordings.stop();
	records.deleteRecordings([recording]);
	expect(records.runs.get({ graphId: "intake", name: "r1" })).toBeUndefined();
	expect(records.cases.get(pinned?.name as string)).toMatchObject({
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

test("T89: the same input and seed on two threads is one case, the newest; an older home re-hashed once, said once; a started experiment keeps its cases", () => {
	const made = poolWith([onThread("e1", "T1", NOW - 3000)]);
	const { records } = made;
	const { cases } = wholePool(records, "intake");
	Cases.pinned(records, cases);
	const [pinned] = cases;
	const started = records.experiments.add(
		"offer?",
		setupOf([], {
			asked: {
				v1: {
					waves: [{ at: "", cases: [pinned?.name as string], replays: 3 }],
				},
			},
		}),
	);
	readIn(made, [onThread("e2", "T2", NOW - 2000)], 6);
	expect(records.poolOf("intake").map((entry) => entry.case)).toEqual(["r2"]);
	expect(
		wholePool(records, "intake").cases.map(({ sourceRun }) => sourceRun),
	).toEqual(["r2"]);
	records.sayCasesFoldedOnce();
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBe(
		"1 recorded run was the same case on another thread: counted once",
	);
	records.sayCasesFoldedOnce();
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBeUndefined();
	expect(
		records.experiments.get(started.n)?.setup.asked?.v1?.waves[0]?.cases,
	).toEqual([pinned?.name as string]);
	expect(records.cases.get(pinned?.name as string)?.sourceRun).toBe("r1");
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
	const found = wholePool(records, "intake");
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
	const undeclared = wholePool(made.records, "intake");
	const name = undeclared.cases[0]?.name;
	expect(undeclared.told).toContain(
		`a version's search on ["documents"] may need items the original never read: declare it under store.seed (${name})`,
	);
	writeFileSync(
		join(made.folder, "gbench.json"),
		JSON.stringify({ store: { seed: [["documents"]] } }),
	);
	const declared = wholePool(made.records, "intake");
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
	const found = wholePool(made.records, "intake");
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
	expect(wholePool(made.records, "intake").told).toContain(`${said} (r1)`);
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
	const found = wholePool(made.records, "intake");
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

test("T131 reopened: 132 nested cases of 12 application threads are 12 conversations, a count one of each", () => {
	const { records } = appRecorded();
	const found = wholePool(records, "profile_reading", {
		from: "profile_reading",
	});
	const threadOf = (name: string) =>
		records.entries.get(
			records.runs.get({ graphId: "profile_reading", name })?.runId ?? "",
		)?.thread;
	expect(found.listed).toHaveLength(132);
	const order = drawOrder(records, found.listed, { first: [] });
	expect(order).toHaveLength(12);
	const runOf = new Map(found.listed.map(({ name, run }) => [name, run]));
	expect(
		new Set(order.map((name) => threadOf(runOf.get(name) ?? ""))).size,
	).toBe(12);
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
	const { told } = wholePool(records, "intake");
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
	const { cases } = wholePool(records, "intake");
	const limits = Object.fromEntries(
		cases.map((each) => [
			each.input && (each.input as { userId: string }).userId,
			each.recursionLimit,
		]),
	);
	expect(limits).toEqual({ u1: 60, u2: undefined });
	Cases.pinned(records, cases);
	const pinned = cases.find((each) => each.recursionLimit === 60);
	expect(records.cases.get(pinned?.name as string)?.recursionLimit).toBe(60);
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
	const { told } = wholePool(records, "intake");
	expect(told).toContain(
		"not hermetic: store namespace [\"profile_changes\",\"u1\"]: a get after the run's own put read a value the run didn't write (written outside the graph); a replay can't reproduce it. Keep the outcome under its own key (see the skill's replayable-graphs.md) (r1)",
	);
	expect(told).toContain(
		'not hermetic: store namespace ["profile_changes","u2"]: a get read a value another writer changed during the run; its replay may read otherwise (see the skill\'s replayable-graphs.md) (r2)',
	);
});

test("V5-m9: one draw names its cases one way: a run name a step's case holds already prefixes them all with the graph", () => {
	const { records } = poolWith(
		["e1", "e2", "e3"].map((entry, at) => invoked(entry, `u${at}`)),
	);
	const [drafted] = wholePool(records, "intake").cases;
	const { added: _added, ...stepCase } = drafted as NonNullable<typeof drafted>;
	records.cases.add({
		...stepCase,
		name: "r2",
		node: "read",
		taskId: "t-read",
	});
	const names = wholePool(records, "intake").cases.map(({ name }) => name);
	expect(names).toEqual(["intake-r1", "intake-r2", "intake-r3"]);
});

test("a tags program that names only the first turns: each thread is one conversation, its name on every turn, whatever later turns are named", () => {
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
	const { cases, listed } = wholePool(records, "intake");
	expect(listed).toHaveLength(9);
	expect(new Set(listed.map(({ conversation }) => conversation))).toEqual(
		new Set(["Ana", "Ben", "Cleo"]),
	);
	expect(
		listed.every(({ conversation, group }) => group === conversation),
	).toBe(true);
	expect(Cases.countedOf(cases)).toEqual({ count: 9, threads: 3 });
	expect(drawOrder(records, listed, { first: [] })).toHaveLength(3);
	// played since, one more turn with no tag: not a fourth person
	expect(
		new Set(
			wholePool(records, "intake", {
				from: ["intake/r2", "intake/r9"],
			}).listed.map(({ conversation }) => conversation),
		),
	).toEqual(new Set(["Ana", "Cleo"]));
});

test("a step's case from an app's run takes the configurable the app called it with", () => {
	const [invoke, ...rest] = invoked("e1", "u1");
	const called = { ...JSON.parse(invoke as string), configurable: { user: 7 } };
	const { records, folder } = poolWith([[JSON.stringify(called), ...rest]]);
	const run = { graphId: "intake", name: "r1" };
	records.state.addCheckpoint(run, {
		...{ namespace: "", checkpointId: "c0", step: 0, next: ["read"] },
		...{ values: { userId: "u1" }, createdAt: new Date(NOW).toISOString() },
	});
	const task = { namespace: "", node: "read", taskId: "t1", step: 1 };
	records.state.addTaskInput(run, { ...task, input: {} });
	records.calls.add(run, {
		...{ kind: "model", n: 1, node: "read", path: ["read"], step: 1 },
		...{ state: "ended", source: "live" },
	});
	const [listed] = recordedCases(
		records,
		folder,
		{ graph: "intake", step: "read" },
		[{ kind: "run", graph: "intake", run: "r1" }],
		{ openedAt: "" },
	).listed;
	expect(
		recordedCases(
			records,
			folder,
			{ graph: "intake", step: "read" },
			[{ kind: "run", graph: "intake", run: "r1" }],
			{ openedAt: "", only: [listed?.name ?? ""] },
		).cases,
	).toMatchObject([{ sourceRun: "r1", configurable: { user: 7 } }]);
});
