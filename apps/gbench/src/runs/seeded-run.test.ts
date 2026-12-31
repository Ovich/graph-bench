// CLI decision 10: `run --seed <file>`'s file, a JSON array of items, made the seed file the hook's private store reads.
import { afterAll, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { callLines, folderWith, NOW } from "../calls/capture-fixture-files";
import { CallReading } from "../calls/reading";
import { recountSeededRuns, spendingOf } from "../cost";
import { setDailyBudget } from "../cost/daily-budget";
import { runCostOf } from "../cost/reading/call-pricing";
import { priceTableOf } from "../cost/reading/price-table";
import { git } from "../lib/git-fixture";
import { moneyText } from "../lib/money-text";
import { Recording } from "../recording";
import { Records } from "../records";
import { State } from "../state/reading";
import { Versions } from "../versions";
import { STAND_IN_HOOK } from "../versions/fixtures/stand-in-hook";
import { Runs } from ".";
import { seededRunAnswer } from "./run-verbs";
import { startedWords } from "./run-words";
import { seedOfText, startSeededRun } from "./seeded-run";

const root = mkdtempSync(join(tmpdir(), "gbench-seeded-run-"));
const opened: Records[] = [];
// T129: each stop waits on its own bounds (its server's PID tree, its port free); under load that is past the hook's
// default 5 s, and a stop cut short would run on into the next file, its servers stopped as not this file's
afterAll(async () => {
	for (const records of opened) {
		await Versions.stop({ records, folder: "" }, "all").catch(() => {});
		records.close();
	}
	rmSync(root, { recursive: true, force: true });
}, 60_000);

test("a seed file's items, each namespace taken whole; key null a namespace taken empty; anything else refused", () => {
	expect(
		seedOfText(
			JSON.stringify([
				{ namespace: ["documents", "u1"], key: "cv", value: { text: "…" } },
				{
					namespace: ["documents", "u1"],
					key: "letter",
					value: 1,
					updated_at: "2026-12-01T00:00:00Z",
				},
				{ namespace: ["profile_writes", "u1"], key: null },
			]),
			"intake-gap",
		),
	).toEqual({
		case: "intake-gap",
		namespaces: [
			["documents", "u1"],
			["profile_writes", "u1"],
		],
		items: [
			{ namespace: ["documents", "u1"], key: "cv", value: { text: "…" } },
			{
				namespace: ["documents", "u1"],
				key: "letter",
				value: 1,
				updated_at: "2026-12-01T00:00:00Z",
			},
		],
	});
	expect(seedOfText("{bad", "c")).toHaveProperty("refused");
	expect(
		seedOfText(JSON.stringify({ namespaces: [], items: [] }), "c"),
	).toHaveProperty("refused");
	expect(
		seedOfText(JSON.stringify([{ namespace: "documents", key: "a" }]), "c"),
	).toHaveProperty("refused");
});

test("T124: a seed file's empty namespace, a placeholder that names no run id: each refused, its form said", () => {
	const refusedOf = (item: object) =>
		(seedOfText(JSON.stringify([item]), "c") as { refused?: string }).refused;
	expect(refusedOf({ namespace: [], key: "a", value: {} })).toBe(
		'--seed item 1: its namespace is empty; give it at least one part, ["documents", "u1"]',
	);
	expect(
		refusedOf({ namespace: ["t", "{configurable.nope}"], key: "a", value: {} }),
	).toBe(
		'--seed item 1: "{configurable.nope}" names no run id; a namespace part may be "{configurable.thread_id}" or "{configurable.run_id}"',
	);
});

test("V4-8: an item of the wrong shape (a string namespace, a part not a string, a key not a string) is named with its number and why", () => {
	const refusedOf = (items: unknown[]) =>
		(seedOfText(JSON.stringify(items), "c") as { refused?: string }).refused;
	const sound = { namespace: ["documents", "u1"], key: "a", value: {} };
	expect(
		refusedOf([sound, { namespace: "documents", key: "a", value: {} }]),
	).toBe(
		'--seed item 2: its namespace is a string; give its parts as an array, ["documents", "u1"]',
	);
	expect(
		refusedOf([{ namespace: ["documents", 1], key: "a", value: {} }]),
	).toBe(
		"--seed item 1: its namespace part 2 is a number; each part is a string",
	);
	expect(refusedOf([{ namespace: ["documents"], value: {} }])).toBe(
		'--seed item 1: it has no key; give it one, or "key": null for a namespace taken empty',
	);
	expect(refusedOf([{ namespace: ["documents"], key: 3, value: {} }])).toBe(
		'--seed item 1: its key is a number; give it a string, or "key": null for a namespace taken empty',
	);
	expect(refusedOf(["documents"])).toBe(
		'--seed item 1: it is a string, not { "namespace": [..], "key": "..", "value": .. }',
	);
});

test("m5: a namespace LangGraph's store refuses (a dotted part, an empty one, the reserved root) and a null value: each refused, its form said", () => {
	const refusedOf = (item: object) =>
		(seedOfText(JSON.stringify([item]), "c") as { refused?: string }).refused;
	expect(refusedOf({ namespace: ["profile.u1"], key: "a", value: {} })).toBe(
		'--seed item 1: "profile.u1" holds a period, which LangGraph\'s store refuses in a namespace part; give its parts apart, ["profile", "u1"]',
	);
	expect(refusedOf({ namespace: ["", "x"], key: "a", value: {} })).toBe(
		'--seed item 1: its namespace holds an empty part, which LangGraph\'s store refuses; give each part a name, ["documents", "u1"]',
	);
	expect(
		refusedOf({ namespace: ["langgraph", "x"], key: "a", value: {} }),
	).toBe(
		'--seed item 1: its namespace starts with "langgraph", the root LangGraph\'s store keeps for itself; give it another, ["documents", "u1"]',
	);
	expect(
		refusedOf({ namespace: ["documents", "u1"], key: "a", value: null }),
	).toBe(
		'--seed item 1: its value is null, which LangGraph\'s store takes as a delete; give it a value, or "key": null for a namespace taken empty',
	);
	expect(refusedOf({ namespace: ["documents", "u1"], key: "a" })).toBe(
		'--seed item 1: it has no value; give it one, or "key": null for a namespace taken empty',
	);
	// a namespace taken empty needs no value
	expect(
		refusedOf({ namespace: ["documents", "u1"], key: null }),
	).toBeUndefined();
});

/** A repository whose original is served by the stand-in Agent Server, and a one-item seed. */
function seededRepo(name: string) {
	const fixtures = join(
		import.meta.dir,
		"..",
		"versions",
		"fixtures",
	).replaceAll("\\", "/");
	const bun = process.execPath.replaceAll("\\", "/");
	const repo = join(root, name);
	git(root, "init", "-q", "-b", "main", repo);
	writeFileSync(
		join(repo, "gbench.json"),
		JSON.stringify({
			versions: {
				serve: `"${bun}" "${fixtures}/fake-agent-server.ts" {port} answers`,
			},
		}),
	);
	git(repo, "add", ".");
	git(repo, "commit", "-qm", "one");
	const records = Records.open(repo, {
		home: join(root, `${name}-home`),
		clock: () => new Date(),
	});
	opened.push(records);
	const seed = seedOfText(
		JSON.stringify([{ namespace: ["documents", "u1"], key: "cv", value: 1 }]),
		"gap",
	);
	if ("refused" in seed) throw new Error(seed.refused);
	return { records, repo, seed };
}

/** The intake's part, as the hook's invoke line of a seeded run's root makes it (T71, T83). */
function seededRootKept(
	records: Records,
	repo: string,
	threadId: string,
	input: unknown,
) {
	Runs.keepEntry(
		records,
		repo,
		{
			type: "invoke",
			t: Date.now(),
			pid: 1,
			entry: `e-${threadId}`,
			root_run_id: `e-${threadId}`,
			thread: threadId,
			graph: "shop",
			input,
			configurable: {},
		} as Parameters<typeof Runs.keepEntry>[2],
		{},
	);
}

const answerContext = (records: Records, repo: string) =>
	({
		folder: repo,
		clock: () => new Date(),
		authHeader: undefined,
		records,
	}) as unknown as Parameters<typeof seededRunAnswer>[0];

test("T83: a seeded run that throws is failed, with its error and its server's log, never success", async () => {
	const { records, repo, seed } = seededRepo("throws");
	const input = { topic: "x", fail: "owner: expected object, got string" };
	const started = await startSeededRun(
		{ records, folder: repo },
		"shop",
		input,
		seed,
		{ hook: STAND_IN_HOOK },
	);
	seededRootKept(records, repo, started.threadId, input);
	const answer = await seededRunAnswer(
		answerContext(records, repo),
		"shop",
		seed,
		started,
		false,
	);
	expect(answer.exit).toBe(EXIT.failed);
	expect(answer.text).toContain(
		"failed on the original's server: GraphValueError: owner: expected object, got string",
	);
	const log = /its server's log: (.+)$/m.exec(answer.text)?.[1] ?? "";
	expect(existsSync(log)).toBe(true);
	const [run] = records.runs.list({ graphId: "shop", limit: 5 });
	expect(run?.status).toBe("error");
	expect(run?.error).toContain("owner: expected object, got string");
	expect(answer.next).toEqual([`gbench show shop/${run?.name}`]);
}, 120_000);

test("V1-51: a seeded run that found no key says how the bench's servers get their environment", async () => {
	const { records, repo, seed } = seededRepo("no-key");
	const input = { topic: "x", fail: "Anthropic API key not found" };
	const started = await startSeededRun(
		{ records, folder: repo },
		"shop",
		input,
		seed,
		{ hook: STAND_IN_HOOK },
	);
	seededRootKept(records, repo, started.threadId, input);
	const answer = await seededRunAnswer(
		answerContext(records, repo),
		"shop",
		seed,
		started,
		false,
	);
	expect(answer.exit).toBe(EXIT.failed);
	// the log's line (the fixture's `Error: Anthropic API key not found`) is the stream's error already: not said twice
	expect(answer.text).not.toContain("its server's log says:");
	expect(answer.text).toContain(
		"hint: ANTHROPIC_API_KEY is not in the bench's server's environment",
	);
}, 120_000);

test("T105: a seeded run that throws fails its nested graphs' runs too: none is kept as a case, and record says why", async () => {
	const { records, repo, seed } = seededRepo("throws-nested");
	writeFileSync(
		join(repo, "langgraph.json"),
		JSON.stringify({
			graphs: { shop: "./g.ts:graph", reading: "./g.ts:graph" },
		}),
	);
	const input = { topic: "x", fail: "reading: refuse this call" };
	const started = await startSeededRun(
		{ records, folder: repo },
		"shop",
		input,
		seed,
		{ hook: STAND_IN_HOOK },
	);
	seededRootKept(records, repo, started.threadId, input);
	Runs.keepEntry(
		records,
		repo,
		{
			type: "invoke",
			t: Date.now(),
			pid: 1,
			entry: "e-nested",
			root_run_id: `e-${started.threadId}`,
			parentEntry: `e-${started.threadId}`,
			graph: "reading",
			input: { userId: "u1" },
			configurable: {},
		} as Parameters<typeof Runs.keepEntry>[2],
		{},
	);
	await seededRunAnswer(
		answerContext(records, repo),
		"shop",
		seed,
		started,
		false,
	);
	const [nested] = records.runs.list({ graphId: "reading", limit: 5 });
	expect(nested?.status).toBe("error");
	expect(nested?.error).toContain("reading: refuse this call");
	expect(records.poolOf("reading")).toEqual([]);
	expect(
		Recording.poolGraphsOf(records).map(({ graph, unkept }) => [
			graph,
			unkept?.why,
		]),
	).toEqual([
		["shop", "its run failed: a failed run fills no case"],
		["reading", "its run failed: a failed run fills no case"],
	]);
}, 120_000);

test("T83: a seeded run keeps its input, its final state and its output, and is said seeded, never the app's", async () => {
	const { records, repo, seed } = seededRepo("keeps");
	const input = { topic: "x" };
	const started = await startSeededRun(
		{ records, folder: repo },
		"shop",
		input,
		seed,
		{ hook: STAND_IN_HOOK },
	);
	seededRootKept(records, repo, started.threadId, input);
	const answer = await seededRunAnswer(
		answerContext(records, repo),
		"shop",
		seed,
		started,
		false,
	);
	expect(answer.exit).toBe(EXIT.done);
	const [head] = records.runs.list({ graphId: "shop", limit: 5 });
	const run = head && records.runs.get(head);
	expect(run?.status).toBe("success");
	expect(run?.input).toEqual(input);
	expect(run?.values).toMatchObject({ reply: "it comes Monday, says nobody" });
	expect(run && run.endedAt !== run.startedAt).toBe(true);
	const context = { records };
	expect(run && State.show.steps(context, run, {}).text).not.toContain(
		"no checkpoint state recorded",
	);
	// labelled seeded: the run, its entry, the pool
	expect(run && startedWords(run)).toBe("seeded");
	expect(records.entries.get(`e-${started.threadId}`)?.origin).toBe("seeded");
}, 120_000);

test('T83: an app\'s run without checkpoints says why, never "a run from before 0.1.2"', () => {
	const { records, folder } = folderWith();
	opened.push(records);
	Runs.keepEntry(records, folder, {
		type: "invoke",
		t: NOW,
		pid: 1,
		entry: "a1",
		root_run_id: "a1",
		graph: "shop",
		input: {},
		configurable: {},
	} as Parameters<typeof Runs.keepEntry>[2]);
	const [run] = records.runs.list({ graphId: "shop", limit: 5 });
	const text = run ? State.show.steps({ records }, run, {}).text : "";
	expect(text).toContain(
		"a run from the app: the hook keeps its calls and store, not its state",
	);
	expect(text).not.toContain("0.1.2");
});

test("CLI decision 10: run --seed starts the original's hooked server, writes the seed file it reads, and runs there", async () => {
	const { records, repo, seed } = seededRepo("app");
	const started = await startSeededRun(
		{ records, folder: repo },
		"shop",
		{ topic: "x" },
		seed,
		{ hook: STAND_IN_HOOK },
	);
	await started.ended;
	expect(started.id).toStartWith("seeded-run:");
	const file = join(
		Versions.storeSeedsFolderOf(records),
		`${encodeURIComponent(started.id)}.json`,
	);
	expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(seed);
	const startedWith = join(
		Versions.captureFolderOf(records, "original"),
		"started-with.json",
	);
	expect(existsSync(startedWith)).toBe(true);
	expect(JSON.parse(readFileSync(startedWith, "utf8")).GBENCH_STORE_SEEDS).toBe(
		Versions.storeSeedsFolderOf(records),
	);
	// T82: --thread is the thread the seeded run is given, what its seed's `{configurable.thread_id}` reads
	const onThread = await startSeededRun(
		{ records, folder: repo },
		"shop",
		{ topic: "x" },
		seed,
		{ hook: STAND_IN_HOOK, threadId: "offer-thread" },
	);
	await onThread.ended;
	expect(onThread.threadId).toBe("offer-thread");
}, 120_000);

/** 12 seeded runs as a version server's hook writes them, each one priced model call; `keptAsBench` false: as kept before T71. */
function twelveSeededRuns(keptAsBench: boolean) {
	const made = folderWith();
	const { records } = made;
	setDailyBudget(
		records,
		3,
		"three dollars",
		new Date(NOW - 86_400_000).toISOString(),
	);
	const intake = {
		...made.intake,
		keptCall: (call: Parameters<typeof Runs.keepAppRun>[2]) =>
			Runs.keepAppRun(records, made.folder, call, false),
		rootsClosed: (closings: Parameters<typeof Runs.closeEntryRuns>[1]) =>
			Runs.closeEntryRuns(records, closings),
		keptEntry: (
			line: Parameters<typeof Runs.keepEntry>[2],
			_file: string,
			seeded?: Parameters<typeof Runs.keepEntry>[3],
		) =>
			Runs.keepEntry(
				records,
				made.folder,
				line,
				keptAsBench ? seeded : undefined,
			),
	};
	const versionFolder = join(
		records.project.captureFolder,
		"versions",
		"original",
	);
	mkdirSync(versionFolder, { recursive: true });
	const lines = Array.from({ length: 12 }, (_, index) => {
		const replay = `seeded-run:${index}`;
		Versions.writeSeedFile(records, replay, {
			case: "soft",
			namespaces: [["documents", "u1"]],
			items: [{ namespace: ["documents", "u1"], key: "cv", value: index }],
			// T71: the first one given --label
			...(index === 0 ? { label: "cv-gap" } : {}),
		});
		const at = NOW - 60_000 + index * 1000;
		return [
			JSON.stringify({
				type: "invoke",
				t: at,
				pid: 77,
				entry: `s${index}`,
				root_run_id: `s${index}`,
				run_id: `vs-run-${index}`,
				replay,
				graph: "soft_skills",
				input: { owner: { person: "p1" } },
				configurable: {},
			}),
			...callLines(
				77,
				index,
				at + 10,
				{
					run_id: `vs-run-${index}`,
					entry: `s${index}`,
					assistant_id: "soft_skills",
					node: "write",
				},
				{ request: '{"model":"claude-haiku-5-5"}' },
			),
		];
	}).flat();
	writeFileSync(join(versionFolder, "77.jsonl"), `${lines.join("\n")}\n`);
	// the project's own process under the same pid: an app run, never taken for a seeded one
	writeFileSync(
		made.file(77),
		`${[
			JSON.stringify({
				type: "invoke",
				t: NOW - 5000,
				pid: 77,
				entry: "a1",
				root_run_id: "a1",
				graph: "soft_skills",
				input: {},
				configurable: {},
			}),
			...callLines(
				77,
				99,
				NOW - 4990,
				{ entry: "a1", assistant_id: "soft_skills", node: "write" },
				{ request: '{"model":"claude-haiku-5-5"}' },
			),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	opened.push(records);
	const runsOf = () =>
		records.runs
			.listings({ graphId: "soft_skills", limit: 50 })
			.filter((run) => records.runs.get(run)?.runId !== "a1");
	const showCost = () =>
		runsOf().reduce((sum, { name }) => {
			const row = records.runs.get({ graphId: "soft_skills", name });
			const calls = row
				? CallReading.read(records, row).map((read) => read.record)
				: [];
			return sum + (runCostOf(priceTableOf(made.folder), calls).cost ?? 0);
		}, 0);
	return { records, runsOf, showCost };
}

test("T71: 12 seeded runs: each shows its call in record <n>, and the budget's recordings count their sum", () => {
	const { records, runsOf, showCost } = twelveSeededRuns(true);
	expect(runsOf().map((run) => run.calls)).toEqual(Array(12).fill(1));
	expect(runsOf().map((run) => run.byBench)).toEqual(Array(12).fill(true));
	// --label: the run's name and label, as a plain run's; the others numbered
	const labelled = records.runs.get({ graphId: "soft_skills", name: "cv-gap" });
	expect(labelled?.label).toBe("cv-gap");
	expect(labelled?.runId).toBe("s0");
	const sum = showCost();
	expect(sum).toBeGreaterThan(0);
	expect(spendingOf(records)?.spent.recordings).toBeCloseTo(sum, 12);
	// nothing to recount: kept as the bench's
	recountSeededRuns(records);
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBeUndefined();
});

test("T71: an old-shape home's seeded runs, counted at the next start by exactly their cost, said once, never twice", () => {
	const { records, showCost } = twelveSeededRuns(false);
	expect(spendingOf(records)?.spent.recordings).toBe(0);
	const sum = showCost();
	recountSeededRuns(records);
	expect(spendingOf(records)?.spent.recordings).toBeCloseTo(sum, 12);
	expect(records.runs.ofRunId("a1")?.byBench).toBe(false);
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBe(
		`12 seeded runs counted: +${moneyText(sum)} in recordings`,
	);
	recountSeededRuns(records);
	expect(spendingOf(records)?.spent.recordings).toBeCloseTo(sum, 12);
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBeUndefined();
});

test("T71: run --seed --background answers at once, exit 3; the instance reads the run to its end after", async () => {
	const { records, repo, seed } = seededRepo("slow");
	const started = await startSeededRun(
		{ records, folder: repo },
		"shop",
		{ topic: "x", slowMs: 3000 },
		seed,
		{ hook: STAND_IN_HOOK },
	);
	const at = performance.now();
	const answer = await seededRunAnswer(
		answerContext(records, repo),
		"shop",
		seed,
		started,
		true,
	);
	expect(performance.now() - at).toBeLessThan(1000);
	expect(answer.exit).toBe(EXIT.stillRunning);
	expect(answer.text).toContain("started in the background");
	expect(answer.next).toEqual(["gbench record"]);
	let ended = false;
	void started.ended.then(() => {
		ended = true;
	});
	await Bun.sleep(100);
	expect(ended).toBe(false);
	await started.ended;
	expect(performance.now() - at).toBeGreaterThan(2500);
}, 120_000);
