// What is kept of the experiments' readings is what a bench started now would read, after every kind of write the records
// have: a new one missing here fails. And a write is read again for its own experiment, however many others there are.
import { Database } from "bun:sqlite";
import { afterEach, expect, setSystemTime, test } from "bun:test";
import { utimesSync } from "node:fs";
import { dirname } from "node:path";
import { Compare } from "../compare";
import { setDailyBudget } from "../cost/daily-budget";
import { LINE_MARKS, Records, type RecordsReader } from "../records";
import { experimentsWhole } from "./experiments-whole.fixture";
import { Halts } from "./halts";
import { EXPERIMENTS_KEPT } from "./reading/experiments-kept";
import { Overview } from "./reading/overview";
import { answerAsPanel, FILE, type Shop, shopWith } from "./shop.fixture";
import { Work } from "./work";

const SOONER = "Monday it comes, thank you";
const EARLIER = "Monday, your order comes";

afterEach(() => {
	setSystemTime();
});

const asShown = (records: Records): string =>
	JSON.stringify(experimentsWhole(records));

/** The same by a bench started now: nothing in memory, its own connection. */
function readAnew({ folder, records, context }: Shop): string {
	const kept = Records.memoryOf(records, EXPERIMENTS_KEPT, () => undefined);
	Records.forgetMemory(records, EXPERIMENTS_KEPT);
	const { today } = records;
	const opened = Object.assign(
		Records.open(folder, { home: dirname(folder), clock: context.clock }),
		{ today },
	);
	try {
		return asShown(opened);
	} finally {
		opened.close();
		Records.forgetMemory(records, EXPERIMENTS_KEPT);
		if (kept) Records.memoryOf(records, EXPERIMENTS_KEPT, () => kept);
	}
}

/** What is kept says what is read anew. Whether it moved since `before`. */
function expectSame(shop: Shop, after: string): string {
	const shown = asShown(shop.records);
	const anew = readAnew(shop);
	if (shown !== anew)
		expect({ after, shown: JSON.parse(shown) }).toEqual({
			after,
			shown: JSON.parse(anew),
		});
	expect(shown).toBe(anew);
	return shown;
}

/** One finished, one open with a version judged. */
async function twoExperiments(): Promise<Shop> {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	await shop.finish();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("b", SOONER)));
	return shop;
}

/** Of a run nothing else wrote. */
const RUN = { graphId: "shop", name: "r90" };
/** What the hook kept of it. */
const ENTRY = {
	t: Date.parse("2026-12-19T11:00:00Z"),
	pid: 5,
	entry: "run-r90",
	root_run_id: "run-r90",
};
/** The writes of an entry, none of whose own words a reading of the experiments takes. */
const entryChanged = (
	change: (entries: Records["entries"], entry: string) => unknown,
): Write => ({
	make: ({ records }) => change(records.entries, ENTRY.entry),
});
const caseOf = ({ records }: Shop, n: number, name = "r1") => {
	const found = records.cases.get(n, name);
	if (!found) throw new Error(`no case ${name}`);
	const { added: _, ...made } = found;
	return made;
};
const experimentOf = ({ records }: Shop, n: number) => {
	const found = records.experiments.get(n);
	if (!found) throw new Error(`no experiment ${n}`);
	return found;
};
const comparisonOf = ({ records }: Shop, experiment = 2) => {
	const [found] = records.comparisons.of(experiment);
	if (!found) throw new Error("no comparison");
	return found;
};
const sampleOf = ({ records }: Shop, n: number) => {
	const [held] = records.experiments.held(n);
	const found = held && records.samples.get(held.sampleId);
	if (!found) throw new Error("no sample");
	return { held, found };
};

/** What the page shows of the experiments moves with it, or need not. */
interface Write {
	make: (shop: Shop) => unknown;
	moves?: true;
}

/** Every write of a table the experiments are read from, in an order each finds what it needs. */
const WRITES: Record<string, Write> = {
	// what a line does now, while there is an experiment open
	"now.keepLine": {
		make: ({ records }) => {
			const at = Date.now();
			records.now.keepLine(records.project.place, {
				line: { typed: "gbench try v1", version: "v1" },
				doing: "v1: 1 of 6 replays in",
				step: { what: "replaying", since: at },
				out: [],
				before: 0,
				began: { line: "gbench try v1", at, recordedAt: at },
			});
		},
		moves: true,
	},
	"now.keepBench": {
		make: ({ records }) => records.now.keepBench({} as never),
	},
	"now.keepLab": {
		make: ({ records }) => records.now.keepLab("1", { inFlight: { a: 1 } }),
	},
	"now.keepHeld": {
		make: ({ records }) => records.now.keepHeld({ dollars: 1 }),
	},
	"now.clear": { make: ({ records }) => records.now.clear(), moves: true },
	// a case with no run yet: the threads none is named after are said from here on
	"experiments.setup": {
		make: (shop) => {
			const { setup } = experimentOf(shop, 2);
			const cases = { ...setup.file.read.cases, "to come": {} };
			shop.records.experiments.setup(2, {
				...setup,
				file: { ...setup.file, read: { ...setup.file.read, cases } },
			});
		},
		moves: true,
	},
	"runs.create": {
		make: ({ records }) =>
			records.runs.create({
				...RUN,
				runId: "run-r90",
				threadId: "thread-90",
				startedBy: "graph-bench",
				byBench: true,
				worktree: "",
				commit: "",
				input: { topic: "another" },
			}),
		moves: true,
	},
	"runs.update": {
		make: ({ records }) => records.runs.update(RUN, { status: "running" }),
		moves: true,
	},
	"state.addCheckpoint": {
		make: ({ records }) =>
			records.state.addCheckpoint(RUN, {
				namespace: "",
				checkpointId: "c0",
				step: 0,
				next: ["plan"],
				values: { topic: "another" },
				createdAt: "2026-12-19T09:00:00Z",
			}),
	},
	"state.removeSteps": {
		make: ({ records }) => records.state.removeSteps(RUN),
	},
	"entries.add": {
		make: ({ records }) =>
			records.entries.add({
				...ENTRY,
				type: "invoke",
				graph: "shop",
				thread: "thread-its-app-names",
				input: { topic: "what its app was asked" },
				configurable: {},
			} as never),
		moves: true,
	},
	"entries.setOutputCut": entryChanged((entries, entry) =>
		entries.setOutputCut(entry, 9),
	),
	"entries.setStepsOut": entryChanged((entries, entry) =>
		entries.setStepsOut(entry, "too many"),
	),
	"entries.setTags": entryChanged((entries, entry) =>
		entries.setTags(entry, [], "hash", { program: "p", rule: 1 }),
	),
	"activity.add": {
		make: ({ records }) =>
			records.activity.add({ kind: "verb", act: true, text: "gbench cost" }),
	},
	"activity.addSaidOnce": {
		make: ({ records }) => records.activity.addSaidOnce(),
	},
	"experiments.question": {
		make: ({ records }) => records.experiments.question(1, "Another question"),
		moves: true,
	},
	"versions.put": {
		make: ({ records }) => {
			for (const version of records.versions.list())
				records.versions.put({ ...version, why: `${version.why}, reworded` });
		},
		moves: true,
	},
	"versions.serving": {
		make: ({ records }) => {
			for (const { name } of records.versions.list())
				records.versions.serving(name, { port: 47_849, pid: 1 } as never);
		},
	},
	"cases.fill": {
		make: (shop) =>
			shop.records.cases.fill({
				...caseOf(shop, 2),
				sourceRun: "r9",
				taskId: "r9-write",
				input: { topic: "question of r9" },
			}),
		moves: true,
	},
	// its model has no price yet
	"samples.add": {
		make: (shop) => {
			const { found } = sampleOf(shop, 2);
			shop.records.samples.add({
				...found,
				id: `${found.id}9`,
				calls: found.calls.map((call) => ({ ...call, cost: null })),
			});
		},
	},
	"experiments.hold": {
		make: (shop) => {
			const { held } = sampleOf(shop, 2);
			shop.records.experiments.hold(2, {
				...held,
				k: 9,
				sampleId: `${held.sampleId}9`,
			});
		},
		moves: true,
	},
	"samples.reprice": {
		make: (shop) =>
			shop.records.samples.reprice(`${sampleOf(shop, 2).found.id}9`, 1, 7),
		moves: true,
	},
	"comparisons.judged": {
		make: (shop) =>
			shop.records.comparisons.judged(comparisonOf(shop).n, [
				{ from: "by hand", item: "p-0", reading: "kind", value: 1 },
			]),
	},
	"comparisons.refiled": {
		make: (shop) => {
			const { n, setup } = comparisonOf(shop);
			shop.records.comparisons.refiled(n, { ...setup, files: [] });
		},
	},
	"comparisons.redraw": {
		make: (shop) => {
			const { n, setup } = comparisonOf(shop);
			shop.records.comparisons.redraw(n, setup);
		},
		moves: true,
	},
	"comparisons.add": {
		make: (shop) => {
			const { setup } = comparisonOf(shop);
			shop.records.comparisons.add(2, () => setup);
		},
	},
	"calibrations.add": {
		make: ({ records }) =>
			records.calibrations.add(2, {
				pairs: [{ id: "p-1", labels: {} }],
			} as never),
	},
	"calibrations.label": {
		make: ({ records }) =>
			records.calibrations.label(1, "p-1", "kind", "A" as never),
	},
	"calibrations.confirm": {
		make: ({ records }) => records.calibrations.confirm(1),
	},
	"calibrations.remove": {
		make: ({ records }) => records.calibrations.remove(1),
	},
	"decisions.add": {
		make: ({ records }) =>
			records.decisions.add(1, {
				version: records.experiments.heldVersions(1)[0] as string,
				kind: "kept",
				reason: "it says when",
			} as never),
	},
	"setups.put": {
		make: (shop) =>
			shop.records.setups.put({
				...experimentOf(shop, 1).setup,
				path: `${shop.folder}/another.yaml`,
			} as never),
	},
	"setups.drop": {
		make: ({ folder, records }) =>
			records.setups.drop(`${folder}/another.yaml`),
	},
	"runDollars.keep": {
		make: ({ records }) => records.runDollars.keep("run-r1", 3, "mark"),
	},
	"runDollars.forget": {
		make: ({ records }) => records.runDollars.forget(),
	},
	"meta.set": {
		make: (shop) => {
			// each word a line leaves, forgotten in turn; what a line at work writes is watched below
			for (const mark of Object.values(LINE_MARKS)) {
				shop.records.meta.set(mark, "");
				expectSame(shop, `meta.set ${mark}`);
			}
		},
	},
	transaction: {
		make: ({ records }) =>
			records.transaction(() => records.experiments.question(2, "In one")),
		moves: true,
	},
	"experiments.state": {
		make: ({ records }) => records.experiments.state(2, "ended"),
		moves: true,
	},
	"experiments.add": {
		make: (shop) =>
			shop.records.experiments.add("A third", experimentOf(shop, 2).setup),
		moves: true,
	},
	"experiments.remove": {
		make: ({ records }) => records.experiments.remove(3),
		moves: true,
	},
	runsBefore: { make: ({ records }) => records.runsBefore(new Date(0)) },
	runsKeptForCases: { make: ({ records }) => records.runsKeptForCases() },
	deleteRuns: {
		make: ({ records }) =>
			records.deleteRuns(
				records.runs
					.list({ limit: 100 })
					.map(({ graphId, name, runId, threadId }) => ({
						graphId,
						name,
						runId,
						threadId,
					})) as never,
			),
	},
	saySeedsFromReadsOnce: {
		make: ({ records }) => records.saySeedsFromReadsOnce(),
	},
	reclaimSpace: { make: ({ records }) => records.reclaimSpace() },
	sweepBlocks: { make: ({ records }) => records.sweepBlocks() },
	deleteExperiment: {
		make: ({ records }) => records.deleteExperiment(1),
		moves: true,
	},
	purgeEverything: {
		make: ({ records }) => records.purgeEverything(),
		moves: true,
	},
};

/** The writes of what no reading of the experiments takes, by the table each is of: no query names it. */
const WRITES_UNREAD: Record<string, readonly string[]> = {
	servers: ["servers.upsert", "servers.remove", "servers.moveTo"],
	graphs: ["graphs.upsert", "graphs.remove"],
	hook_statuses: ["hookStatuses.add"],
	graph_structures: ["structures.keep"],
	recordings: ["recordings.start", "recordings.stop"],
	labs: [
		"labs.create",
		"labs.update",
		"labs.setBeside",
		"labs.setAlone",
		"labs.setCase",
		"labs.addTags",
	],
	variants: ["variants.add", "variants.update"],
	reads: ["reads.add"],
	tasks: ["tasks.add", "tasks.end"],
	checkpoints: ["checkpoints.add"],
	task_io: ["state.addTaskInput", "state.setTaskResult"],
	custom_events: ["state.addCustomEvent"],
	graph_schemas: ["state.setSchemas"],
	store_ops: ["entries.addStoreCall"],
	snapshots: ["entries.addSnapshot"],
	items: ["entries.addItem", "purgeStore"],
	outside_reads: ["entries.addOutsideRead", "entries.setNotHermetic"],
};

/** The writes of what is read again at each look, never kept, by table: a second look makes the same queries of it. */
const WRITES_READ_EACH_TIME: Record<string, readonly string[]> = {
	calls: ["calls.add", "calls.update"],
	captured_calls: [
		"captured.add",
		"captured.completeCut",
		"captured.forgetFile",
		"captured.keepOutOfFile",
		"captured.setFileOffset",
		"captured.setOpenRootsOfFile",
		"captured.removeStartedBefore",
		"captured.removeOf",
		"captured.removeAll",
	],
	tries: ["tries.add", "tries.cutSending", "tries.update"],
};

/** Every writing entry of the records: what they have that a reader of them has not. */
function writingEntries({ folder, records }: Shop): string[] {
	const reader = Records.read(folder, { home: dirname(folder) });
	if (!reader) throw new Error("no records");
	reader.close();
	const functionsOf = (of: object): string[] =>
		Object.entries(of).flatMap(([name, value]) =>
			typeof value === "function"
				? [name]
				: value && typeof value === "object"
					? Object.entries(value)
							.filter(([, each]) => typeof each === "function")
							.map(([each]) => `${name}.${each}`)
					: [],
		);
	const reads = new Set(functionsOf(reader satisfies RecordsReader));
	return functionsOf(records).filter((name) => !reads.has(name));
}

test("after every kind of write, what is kept is what is read anew", async () => {
	const shop = await twoExperiments();
	const known = [
		...Object.keys(WRITES),
		...Object.values(WRITES_UNREAD).flat(),
		...Object.values(WRITES_READ_EACH_TIME).flat(),
	];
	expect(writingEntries(shop).filter((name) => !known.includes(name))).toEqual(
		[],
	);
	let shown = expectSame(shop, "nothing");
	for (const [name, { make, moves }] of Object.entries(WRITES)) {
		make(shop);
		const now = expectSame(shop, name);
		if (moves) expect([name, now === shown]).toEqual([name, false]);
		shown = now;
	}
}, 60_000);

/** Every query made while `read` goes. */
function queriesOf(read: () => unknown): string[] {
	const { query } = Database.prototype;
	const made: string[] = [];
	Database.prototype.query = function (this: Database, sql: string) {
		made.push(sql);
		return query.call(this, sql);
	} as typeof query;
	try {
		read();
	} finally {
		Database.prototype.query = query;
	}
	return made;
}

const isOfTable = (table: string) => (sql: string) =>
	new RegExp(`\\b(FROM|JOIN)\\s+${table}\\b`).test(sql);

test("what its writes are left out for is read by none, or again at each look", async () => {
	const judged = await twoExperiments();
	// before its first version, no budget given, one case with no run: what the runs decide is read
	const opened = shopWith({ dollars: 0 });
	await opened.start();
	const early = shopWith();
	early.write(
		FILE.replace("cases: {}", "cases:\n    to come: { shows: what comes }"),
	);
	await early.start();
	for (const shop of [judged, opened, early]) {
		const anew = queriesOf(() => readAnew(shop));
		for (const table of Object.keys(WRITES_UNREAD))
			expect([table, anew.filter(isOfTable(table))]).toEqual([table, []]);
		asShown(shop.records);
		// any write: what is kept until one goes
		shop.records.meta.set("another mark", "");
		const again = queriesOf(() => asShown(shop.records));
		for (const table of Object.keys(WRITES_READ_EACH_TIME))
			expect([table, again.filter(isOfTable(table)).length]).toEqual([
				table,
				anew.filter(isOfTable(table)).length,
			]);
	}
}, 60_000);

test("while a line works, at each replay and each answer of its judges, what is kept is what is read anew", async () => {
	const shop = await twoExperiments();
	let looks = 0;
	shop.ways.onReplay = (id) => {
		looks++;
		expectSame(shop, `a replay sent: ${id}`);
	};
	const line = shop.tryIt(shop.worktree("c", EARLIER));
	const judged = shop.judged(line);
	let isDone = false;
	void judged.finally(() => {
		isDone = true;
	});
	const { records } = shop;
	while (!isDone) {
		expectSame(shop, `its line: ${Work.doing(records)}`);
		await Bun.sleep(5);
	}
	await judged;
	expect(looks).toBeGreaterThan(3);
	expectSame(shop, "its line's end");
	shop.ways.crashOn = () => "Error: the shop is closed";
	await shop.tryIt(shop.worktree("d", "Monday, it crashes"));
	expectSame(shop, "a version stopped");
	await shop.finish();
	expectSame(shop, "its finish");
}, 60_000);

test("a judge's answers as they are written, and its loop that ends with no write", async () => {
	const shop = await twoExperiments();
	shop.ways.wait = { pollMs: 5, takenMs: 60, answerMs: 60 };
	await shop.tryIt(shop.worktree("c", EARLIER));
	expectSame(shop, "a line its judges left");
	const { records } = shop;
	const files = records.comparisons
		.of(2)
		.flatMap((each) => Compare.judgeFilesOf(records, each))
		.filter(({ answered, items }) => answered < items);
	expect(files.length).toBeGreaterThan(0);
	for (const { path, answers } of files) {
		const before = asShown(records);
		answerAsPanel(records, path);
		// as the judge watch takes it in: the list only counts it
		Compare.readJudgesNow(records);
		expect(expectSame(shop, `answers in ${path}`)).not.toBe(before);
		// written again, as an answer corrected is
		utimesSync(answers, new Date(), new Date(Date.now() + 5_000));
		expectSame(shop, "answers written again");
	}
	const now = Date.now();
	setSystemTime(new Date(now));
	Work.judgeAsked(records);
	expectSame(shop, "a judge asked");
	for (const later of [29_000, 31_000, 61_000, 11 * 60_000, 26 * 3_600_000]) {
		setSystemTime(new Date(now + later));
		expectSame(shop, `${later} ms after its judge asked`);
	}
}, 60_000);

test("the day's budget: a line it stopped, and the budget given since", async () => {
	const shop = shopWith();
	const { records } = shop;
	await shop.start();
	await shop.judged(shop.tryIt("original", { cases: "2" }));
	setDailyBudget(records, 0.01, "go on", "2026-12-19T11:00:00Z");
	const refused = await shop.tryIt(shop.worktree("a", SOONER));
	Halts.note(records, "try", refused);
	const stopped = expectSame(shop, "a line the budget stopped");
	const since = new Date(Date.now() + 1_000).toISOString();
	setDailyBudget(records, 50, "go on", since);
	expect(expectSame(shop, "a budget given")).not.toBe(stopped);
}, 60_000);

test("one opened beside another: its place's own original, words and line", async () => {
	const shop = await twoExperiments();
	const beside = `${shop.folder}/beside.yaml`;
	shop.write(FILE.replace("when their order arrives", "more"), beside);
	await shop.start({ beside: true }, beside);
	const third = shop.records.experiments.list()[0]?.n as number;
	expect(third).toBe(3);
	expectSame(shop, "one opened beside");
	const its = Records.forExperiment(shop.records, experimentOf(shop, third));
	for (const version of its.versions.list()) {
		its.versions.put({ ...version, commit: "0000000" });
		expectSame(shop, `its place's ${version.name}`);
	}
	for (const mark of Object.values(LINE_MARKS)) {
		its.meta.set(mark, "");
		expectSame(shop, `its place's ${mark}`);
	}
}, 60_000);

test("records written by a bench from before its rows were counted: every look reads them anew", async () => {
	const shop = await twoExperiments();
	const its = new Database(
		`${shop.records.project.recordsFolder}/records.sqlite`,
	);
	its.run("DELETE FROM table_marks");
	its.run("UPDATE experiments SET question = 'uncounted' WHERE n = 1");
	its.run("DELETE FROM table_marks");
	its.close();
	expect(shop.records.everyMark()).toBeUndefined();
	expect(expectSame(shop, "a write not counted")).toContain("uncounted");
});

/** So many finished experiments, and one open with a version tried. */
async function shopWithEnded(count: number): Promise<Shop> {
	const shop = shopWith();
	for (let each = 0; each < count; each++) {
		await shop.start();
		await shop.judged(shop.tryIt(shop.worktree(`ended-${each}`, SOONER)));
		await shop.finish();
	}
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("open", SOONER)));
	return shop;
}

test("after a sample is written, as many queries whatever the other experiments", async () => {
	const queriesAfterSample = async (others: number): Promise<number> => {
		const shop = await shopWithEnded(others);
		const n = others + 1;
		asShown(shop.records);
		const { held, found } = sampleOf(shop, n);
		const id = `${found.id}9`;
		shop.records.samples.add({ ...found, id });
		shop.records.experiments.hold(n, { ...held, k: 9, sampleId: id });
		// the page asks for the list, then for the one opened
		return queriesOf(() => {
			Overview.listed(shop.records);
			Overview.shown(shop.records, n);
		}).length;
	};
	expect(await queriesAfterSample(4)).toBe(await queriesAfterSample(1));
}, 60_000);

/** The experiments worked out again over `act`, looked at each time a replay goes and once it is over. */
async function workedOutAgain(
	shop: Shop,
	act: () => Promise<unknown>,
): Promise<number[]> {
	const { records } = shop;
	const keptNow = () =>
		new Map(
			Records.memoryOf(records, EXPERIMENTS_KEPT, () => ({
				byNumber: new Map<number, unknown>(),
			})).byNumber,
		);
	expectSame(shop, "before it");
	let before = keptNow();
	const again = new Set<number>();
	const look = () => {
		expectSame(shop, `its line: ${Work.doing(records)}`);
		const now = keptNow();
		for (const [n, each] of now) if (before.get(n) !== each) again.add(n);
		before = now;
	};
	shop.ways.onReplay = look;
	await act();
	look();
	return [...again].sort();
}

test("a line on the original works out again the experiment at work, and none of those that are over", async () => {
	const shop = await shopWithEnded(2);
	expect(
		await workedOutAgain(shop, () =>
			shop.judged(shop.tryIt("original", { cases: "8" })),
		),
	).toEqual([3]);
}, 60_000);

test("a line on a version another experiment holds too: that one again only where a stop of it is hidden meanwhile", async () => {
	const shop = await twoExperiments();
	const { records } = shop;
	const lineOn = (version: string) => {
		const at = Date.now();
		records.now.keepLine(records.project.place, {
			line: { typed: `gbench try ${version}`, version },
			doing: `${version}: 1 of 6 replays in`,
			out: [],
			before: 0,
			began: { line: `gbench try ${version}`, at, recordedAt: at },
		});
		return Promise.resolve();
	};
	const [shared = ""] = experimentOf(shop, 1).setup.versions.filter(
		(name) => name !== "original",
	);
	expect(await workedOutAgain(shop, () => lineOn(shared))).toEqual([2]);
	await lineOn("another");
	Halts.versionStopped(
		records,
		1,
		shared,
		{ kind: "failed", words: "its server ended" },
		new Date(),
	);
	expect(await workedOutAgain(shop, () => lineOn(shared))).toEqual([1, 2]);
}, 60_000);
