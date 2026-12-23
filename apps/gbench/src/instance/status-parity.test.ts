// T126: the page's status is the CLI's own: for each fact both say, the value the page renders from `/api/state`'s
// `status` is the line bare `gbench` prints. A new disagreement adds a row here.
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
	budgetLineWordsOf,
	type CliStatus,
	type ComparisonDetail,
	columnDecimalsOf,
	columnDollarsText,
	disagreedCountOf,
	disagreedCountWords,
	disagreedWordsOf,
	type ExperimentLine,
	identicalOutputsWordsOf,
	type LabDetail,
	labMatchLineOf,
	type OverviewVerdict,
	type PairReadingSummary,
	type ProjectSpending,
	pythonStoreGapOf,
	type RunListing,
	type StoreLine,
	type StoreOp,
	type StoreView,
	spendKeptWordsOf,
	tooFewWordsOf,
	tryCostWordsOf,
	verdictWordsOf,
} from "@graph-bench/contracts";
import { Calls } from "../calls";
import { folderWith as folderWith2, NOW } from "../calls/capture-fixture-files";
import { captureHookPaths } from "../capture";
import { storeViewLines, storeViewOf } from "../compare";
import { callCostText, costText } from "../cost";
import { budgetVerb } from "../cost/budget-verb";
import { countUnkept, setCap } from "../cost/spending-cap";
import { Discovery } from "../discovery";
import { doctor, doctorText } from "../doctor";
import { labVerb } from "../lab";
import { Recording } from "../recording";
import { Records } from "../records";
import { Runs } from "../runs";
import { nestedProject } from "../runs/nested-run.fixture";
import { runStoreOf } from "../runs/run-store";
import { Checkouts } from "./checkouts";
import { cliStatusOf, pageCliStatusOf, polledCliStatusOf } from "./cli-status";
import { serveAgent } from "./fixtures/agent-server";
import { purgeVerb } from "./purge-verb";
import { labResponse, runsResponse, stateOf, storeResponse } from "./read-api";
import { startServerWatch } from "./server-watch";
import { type InstanceContext, verbRoutes } from "./verb-routes";

const stops: (() => unknown)[] = [];
afterEach(() => {
	for (const stop of stops.splice(0)) stop();
});

function contextAt(folder: string): InstanceContext {
	const home = mkdtempSync(join(tmpdir(), "gbench-parity-"));
	const records = Records.open(folder, { home, clock: () => new Date() });
	stops.push(() => records.close());
	return {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
		defaultServers: [],
		runningServers: () => Promise.resolve([]),
	};
}

const folderWith = (config?: string) => {
	const folder = join(mkdtempSync(join(tmpdir(), "gbench-parity-")), "app");
	mkdirSync(folder);
	if (config) writeFileSync(join(folder, "langgraph.json"), config);
	return folder;
};

/** Bare gbench's text and the page's status, read at once. */
async function both(context: InstanceContext, args: string[] = []) {
	const brief = await verbRoutes.brief(context, {
		verb: "brief",
		args,
		flags: {},
		folder: context.folder,
	});
	// the servers as they answer now, as the brief asks them; the poll's are the watch's, as fresh within its grace
	const status: CliStatus = cliStatusOf(
		context,
		await Discovery.open(context.records, context).viewNow(),
	);
	return { lines: brief.text.split("\n"), status };
}

/** One fact: what the page shows is a line, or the end of a line, the CLI prints. */
const parity = (lines: string[], fact: string, shown: string | undefined) => {
	expect({ fact, shown }).toEqual({ fact, shown: expect.any(String) });
	expect({
		fact,
		said: lines.some((line) => line.trim().endsWith(shown as string)),
	}).toEqual({ fact, said: true });
};

test("T126 parity: recording, store capture, each server's state and capture, as bare gbench says them", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	const off = await both(context, [server.url]);
	parity(off.lines, "recording off", off.status.recording);
	parity(off.lines, "store capture", off.status.storeCapture);
	const words = off.status.servers[server.url];
	parity(off.lines, "server state", words?.state);
	parity(off.lines, "server capture", words?.capture);
	await verbRoutes.record(context, {
		verb: "record",
		args: ["on"],
		flags: { ok: "yes, record" },
		folder: context.folder,
	});
	const on = await both(context);
	expect(on.status.recording).toBe(Recording.briefLine(context.records));
	expect(on.status.recording).toContain("by 'yes, record'");
	parity(on.lines, "recording on", on.status.recording);
	server.stop();
	const gone = await both(context);
	parity(gone.lines, "server gone", gone.status.servers[server.url]?.state);
	// IS-3: down, what it served when last seen, never "not served now"
	expect(gone.status.servers[server.url]?.notServed).toBeUndefined();
	parity(
		gone.lines,
		"last seen serving",
		gone.status.servers[server.url]?.lastSeen,
	);
	// nor the graph ids that line would name (IS-3 with next's notServedGraphs field)
	expect(gone.status.servers[server.url]?.notServedGraphs).toBeUndefined();
}, 30_000);

test("V4-7 parity: off after a recording, the page's line under the switch is the brief's, the recording kept named", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	await verbRoutes.record(context, {
		verb: "record",
		args: ["on"],
		flags: { ok: "yes, record" },
		folder: context.folder,
	});
	await verbRoutes.record(context, {
		verb: "record",
		args: ["off"],
		folder: context.folder,
		flags: {},
	});
	const off = await both(context, [server.url]);
	expect(off.status.recording).toMatch(/^recording: off · rec \d+ kept 0 runs/);
	parity(off.lines, "recording off, rec kept", off.status.recording);
});

test("T126 parity: an app project with no run says the brief's app project line", async () => {
	const context = contextAt(folderWith());
	const { lines, status } = await both(context);
	parity(lines, "app project", status.appProject);
});

/** The page's Store view model (apps/page/src/store/store-rows.ts), loaded by its path: this package's typecheck stays
 * its own, the page's needing the DOM's. */
interface PageStore {
	storeRowsOf(view: StoreView): { kind: string }[];
	storeCountsOf(
		view: StoreView,
		rows: unknown[],
	): { changed: number; changeKinds: string; searchedOutside: number };
	opRowsOf(view: StoreView, rows: unknown[]): { op: StoreOp }[];
	opLeadOf(op: StoreOp): string;
	kindCountsOf(kinds: string[]): { kind: string; count: number }[];
	seedWordsOf(view: StoreView): string;
}
const pageStoreAt = join(
	import.meta.dir,
	"..",
	"..",
	"..",
	"page",
	"src",
	"store",
	"store-rows.ts",
);

test("T128 parity: the Store view, the CLI's show --store against the page's Store tool, read from the same StoreView", async () => {
	const ns = ["profile_writes", "u1"];
	const head = { node: "n", step: 1 } as const;
	// a nested graph's calls took seq 3 and 4: the root's numbering jumps, in both
	const view = storeViewOf(
		{
			namespaces: [ns, ["documents"]],
			items: [{ namespace: ns, key: "w-0", value: 1 }],
		},
		[
			{
				...head,
				seq: 1,
				op: "get",
				namespace: ns,
				key: "w-0",
				result: { namespace: ns, key: "w-0", value: 1 },
			},
			{ ...head, seq: 2, op: "put", namespace: ns, key: "w-0", value: 1 },
			{ ...head, seq: 5, op: "put", namespace: ns, key: "w-2", value: 2 },
			{
				...head,
				seq: 6,
				op: "search",
				namespace: ["notes"],
				result: [{ namespace: ["notes"], key: "n", value: 0 }],
				miss: true,
			},
		] as StoreLine[],
	);
	const {
		kindCountsOf,
		opLeadOf,
		opRowsOf,
		seedWordsOf,
		storeCountsOf,
		storeRowsOf,
	} = (await import(pageStoreAt)) as PageStore;
	const lines = storeViewLines(view);
	const rows = storeRowsOf(view);
	const counts = storeCountsOf(view, rows);
	// the calls and their numbers
	const cliNumbers = lines
		.filter((line) => /^ {2}\d+ n@/.test(line))
		.map((line) => {
			const [n, , op] = line.trim().split(" ");
			return `${n} ${op}`;
		});
	expect(opRowsOf(view, rows).map((each) => opLeadOf(each.op))).toEqual(
		cliNumbers,
	);
	// the changes: a write back as it was is none, in both
	// SH3-14: and counted by kind alike, new items apart from those edited
	expect(lines).toContain(`changes (${counts.changed}): ${counts.changeKinds}`);
	expect(kindCountsOf(rows.map((row) => row.kind))).not.toContainEqual(
		expect.objectContaining({ kind: "edited" }),
	);
	// the searches outside the seed
	expect(lines).toContain(
		`searched outside the seed (${counts.searchedOutside}):`,
	);
	// the seed
	expect(lines[0]).toStartWith(`seed: ${seedWordsOf(view)}`);
});

test("T127 parity: a nested run's origin and call count, and a lab's tries, as the CLI's show says them", async () => {
	const { records, folder } = nestedProject();
	const context: InstanceContext = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
		defaultServers: [],
		runningServers: () => Promise.resolve([]),
	};
	const shown = async (address: string) =>
		(
			await verbRoutes.show(context, {
				verb: "show",
				args: [address],
				flags: {},
				folder,
			})
		).text;
	const listed = (await runsResponse(
		records,
		new URL("http://localhost/api/runs"),
	).json()) as RunListing[];
	const nested = listed.find((run) => run.graphId === "profile_reading");
	const root = listed.find((run) => run.graphId === "intake");
	// the page's origin words end the CLI's started line: "…, nested in intake/r1"
	expect(await shown("profile_reading/r1")).toContain(
		`nested in ${nested?.nestedIn?.graphId}/${nested?.nestedIn?.name}`,
	);
	// the count the picker lists is the count the CLI's show says
	expect(await shown("intake/r1")).toContain(
		`${root?.calls} model call${root?.calls === 1 ? "" : "s"}`,
	);
	// a lab's tries: every try the CLI's show lists, the page's read serves, its failure in the same words
	records.labs.create({
		name: "pace",
		source: { from: "new" },
		folder: join(folder, "pace"),
	});
	records.variants.add({
		name: "pace",
		lab: "pace",
		snapshot: "s",
		changes: [],
	});
	for (let n = 1; n <= 5; n++)
		records.tries.add({
			variant: "pace",
			round: 1,
			n,
			kind: "try",
			status: n === 2 ? "failed" : "answered",
			cost: n === 2 ? null : 0.00001,
			sentMs: n,
			...(n === 2
				? { error: "429 rate_limit_error: slow down" }
				: { response: { content: [{ type: "text", text: `answer ${n}` }] } }),
		} as never);
	const cli = (await shown("v:pace")).split("\n");
	const lab = (await labResponse(records, "pace").json()) as LabDetail;
	const tries = lab.rounds.flatMap((round) => round.tries);
	expect(tries.map((each) => each.address)).toEqual(
		cli.flatMap((line) => /^\s+(v:pace\/t:\d+)\s/.exec(line)?.[1] ?? []),
	);
	for (const each of tries.filter((one) => one.error))
		expect(cli.some((line) => line.includes(each.error as string))).toBe(true);
}, 30_000);

test("V4-4 parity: a try billed but unanswered, its estimate said alike by show v:, show t:n and the page's read", async () => {
	const { records, folder } = nestedProject();
	const context: InstanceContext = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
		defaultServers: [],
		runningServers: () => Promise.resolve([]),
	};
	const shown = async (address: string) =>
		(
			await verbRoutes.show(context, {
				verb: "show",
				args: [address],
				flags: {},
				folder,
			})
		).text;
	records.labs.create({
		name: "held",
		source: { from: "new" },
		folder: join(folder, "held"),
	});
	records.variants.add({
		name: "held",
		lab: "held",
		snapshot: "s",
		changes: [],
	});
	records.tries.add({
		variant: "held",
		round: 1,
		n: 1,
		kind: "try",
		status: "failed",
		cost: 0.00018,
		estimated: true,
		sentMs: 1,
		error: "0 timeout_error: no answer in 60 s",
	});
	const lab = (await labResponse(records, "held").json()) as LabDetail;
	const [held] = lab.rounds.flatMap((round) => round.tries);
	expect(held?.estimated).toBe(true);
	const words = tryCostWordsOf(held as NonNullable<typeof held>);
	expect(words).toBe("about $0.00018, by estimate");
	expect(await shown("v:held")).toContain(words);
	expect(await shown("v:held/t:1")).toContain(words);
}, 30_000);

test("V5-m7 parity: a lab's match line, said alike by show lab: and the page's read, before a send and after", async () => {
	const { records, folder } = nestedProject();
	const context: InstanceContext = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
		defaultServers: [],
		runningServers: () => Promise.resolve([]),
	};
	const matchLines = async (name: string) => {
		const cli = (
			await verbRoutes.show(context, {
				verb: "show",
				args: [`lab:${name}`],
				flags: {},
				folder,
			})
		).text
			.split("\n")
			.find((line) => line.startsWith("match: "));
		const page = labMatchLineOf(
			(await labResponse(records, name).json()) as LabDetail,
		);
		return { cli, page };
	};
	const labWith = async (name: string, match?: LabDetail["match"]) => {
		await labVerb(context, {
			verb: "lab",
			args: [],
			flags: { new: name },
			folder,
		});
		if (match)
			records.variants.add({
				name,
				lab: name,
				snapshot: "s",
				changes: [],
				match,
			});
	};
	await labWith("unsent");
	await labWith("hand", {
		verdict: "nothing to compare",
		why: "a lab written new",
	});
	await labWith("short", { verdict: "differs", byTokens: 76 });
	for (const [name, words] of [
		["unsent", "match: not sent yet"],
		["hand", "match: nothing to compare: a lab written new"],
		["short", "match: differs by 76 tokens"],
	] as const) {
		const { cli, page } = await matchLines(name);
		expect(page).toStartWith(words);
		expect(cli).toBe(page);
	}
}, 30_000);

/** The page's experiment panel and stage, loaded by path: gbench's typecheck never takes in the page's DOM files. */
const pageExperimentAt = (file: string) =>
	join(import.meta.dir, "..", "..", "..", "page", "src", "experiment", file);

test("T123 parity: those held back, in conversations, as show says them; the stage read from the one object", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { showExperiment } = await import("../experiment/show-verb");
	const { Overview } = await import("../experiment/overview");
	// two cases a conversation: the count that differs between cases and conversations
	const shop = shopWith({
		conversations: 36,
		threadOf: (n) => `thread-${Math.floor(n / 2)}`,
	});
	await shop.judged(shop.start());
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: [],
		flags: {},
		folder: shop.folder,
	}).text;
	const [experiment] = Overview.of(shop.records).experiments;
	if (!experiment) throw new Error("no experiment");
	const { heldBackWordsOf } = (await import(
		pageExperimentAt("version-list.tsx")
	)) as { heldBackWordsOf: (shown: typeof experiment) => string };
	// one unit in both: the conversations worked on and those held back
	expect(heldBackWordsOf(experiment)).toBe(
		`${experiment.workedOn} conversations (+${experiment.heldBack} held back)`,
	);
	expect(shown).toContain(
		`, ${experiment.workedOn} conversations, ${experiment.heldBack} held back\n`,
	);
	// the stage: one object, the instance's, read by show's "now:" line and the page's track; the original's replays all
	// in read as done (the page's stage.test pins its track to it)
	expect(experiment.stage?.words).toContain("replayed");
});

test("T132 parity: store capture with a gbench record app and with a hooked server: on in bare gbench, the page and doctor alike", async () => {
	const saved = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-parity-home-"));
	const app = Bun.spawn(["bun", "-e", "setInterval(() => {}, 1000)"], {
		windowsHide: true,
	});
	stops.push(() => app.kill());
	try {
		const context = contextAt(
			folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
		);
		const loaded = (build: string) => {
			const folder = join(
				process.env.GBENCH_HOME as string,
				"capture",
				build,
				"loaded",
			);
			mkdirSync(folder, { recursive: true });
			return folder;
		};
		const off = await both(context);
		parity(off.lines, "store capture, nothing hooked", off.status.storeCapture);
		expect(off.status.storeCapture).toStartWith("store capture: off");
		// an app a gbench record runs, on an older build's hook: its load mark names this project's capture folder
		writeFileSync(
			join(loaded("0.0.1-0123456789ab"), String(app.pid)),
			`${process.pid} ${Date.now()} ${context.records.project.captureFolder}`,
		);
		const withApp = await both(context);
		expect(withApp.status.storeCapture).toBe("store capture: on");
		parity(
			withApp.lines,
			"store capture, a record's app",
			withApp.status.storeCapture,
		);
		expect(withApp.status.recording).not.toContain("(no hooked app running)");
		// doctor reads the records' home the context opened, the same capture folder
		const home = dirname(
			dirname(dirname(context.records.project.recordsFolder)),
		);
		expect(doctorText(await doctor(context.folder, { home }))).toContain(
			"store capture: on",
		);
		// the app ended; a server here loading the hook (this process, on another build's hook) holds it on
		app.kill();
		await app.exited;
		const server = serveAgent("agent");
		stops.push(server.stop);
		writeFileSync(join(loaded("0.0.2-0123456789ab"), String(process.pid)), "");
		const withServer = await both(context, [server.url]);
		expect(withServer.status.storeCapture).toBe("store capture: on");
		parity(
			withServer.lines,
			"store capture, a hooked server",
			withServer.status.storeCapture,
		);
	} finally {
		if (saved === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = saved;
	}
}, 60_000);

test("V3-9 parity: a server on a 0.2.x hook is named with one restart line in bare gbench, the page and doctor alike", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	// this process as the server's, hooked by 0.2.2: its load line names no hook version, and it called the graph
	const captureFolder = context.records.project.captureFolder;
	mkdirSync(captureFolder, { recursive: true });
	const line = (fields: object) =>
		`${JSON.stringify({ t: Date.now(), pid: process.pid, ...fields })}\n`;
	writeFileSync(
		join(captureFolder, `${process.pid}.jsonl`),
		line({
			type: "status",
			phase: "load",
			runtime: "node v24.0.0",
			cwd: context.folder,
			dispatcher: true,
		}) + line({ type: "start", id: "c1", assistant_id: "a1" }),
	);
	const { lines, status } = await both(context, [server.url]);
	const words = status.servers[server.url]?.capture;
	parity(lines, "server capture, a 0.2.x hook", words);
	expect(words).toContain("a hook from an older build: restart the server: ");
	expect(words).toContain(`--port ${new URL(server.url).port}`);
	// the 0.2.x hook has no store capture: never said on beside it
	parity(lines, "store capture, a 0.2.x hook", status.storeCapture);
	expect(status.storeCapture).not.toStartWith("store capture: on");
	const home = dirname(dirname(dirname(context.records.project.recordsFolder)));
	const said = doctorText(await doctor(context.folder, { home }));
	expect(said).toContain(words as string);
	expect(said).not.toContain("store capture: on");
	expect(said).not.toContain("gbench record gbench record");
	expect(said.match(/restart the server/g)?.length).toBe(1);
}, 30_000);

test("V2-8 parity: a recorded run's nested calls and its delete, numbered and changed alike in show --store and the Store tool", async () => {
	const made = folderWith2();
	const ns = ["profile_writes", "u1"];
	const at = (fields: object) =>
		JSON.stringify({ t: NOW - 1000, pid: 5, ...fields });
	const invoked = (entry: string, graph: string, extra: object = {}) =>
		at({
			type: "invoke",
			entry,
			root_run_id: "e1",
			graph,
			input: { userId: "u1" },
			configurable: {},
			...extra,
		});
	const store = (
		entry: string,
		seq: number,
		op: string,
		key: string,
		more: object = {},
	) =>
		at({
			type: "store",
			entry,
			node: entry === "e1" ? "intake" : "profile_written",
			step: seq,
			seq,
			op,
			namespace: ns,
			key,
			...more,
		});
	const w0 = { field: "duty", text: "Stocked shelves" };
	writeFileSync(
		made.file(5),
		`${[
			invoked("e1", "intake_js"),
			at({ type: "item", hash: "h-w0", namespace: ns, key: "w-0", value: w0 }),
			at({ type: "snapshot", entry: "e1", namespace: ns, items: ["h-w0"] }),
			store("e1", 1, "get", "w-0", {
				result: { namespace: ns, key: "w-0", value: w0 },
			}),
			store("e1", 2, "put", "w-0", { value: w0 }),
			invoked("e2", "profile_reading_js", { parentEntry: "e1" }),
			store("e2", 3, "get", "w-0", {
				result: { namespace: ns, key: "w-0", value: w0 },
			}),
			store("e2", 4, "put", "w-1", { value: { text: "a" } }),
			store("e2", 5, "put", "w-2", { value: { text: "b" } }),
			store("e2", 6, "delete", "w-1"),
			store("e1", 7, "delete", "w-0"),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(made.records, {
		...made.intake,
		keptCall: (call: Parameters<typeof Runs.keepAppRun>[2]) =>
			Runs.keepAppRun(made.records, made.folder, call, false),
		keptEntry: (invoked: Parameters<typeof Runs.keepEntry>[2]) =>
			Runs.keepEntry(made.records, made.folder, invoked),
	});
	const root = made.records.entries.get("e1");
	const row = root && made.records.runs.ofRunId(root.runId);
	const view = row && runStoreOf(made.records, row)?.view;
	if (!view) throw new Error("no recorded store");
	const { opLeadOf, opRowsOf, storeRowsOf } = (await import(
		pageStoreAt
	)) as PageStore;
	const lines = storeViewLines(view);
	const cliCalls = lines
		.filter((line) => /^ {2}\d+ \S+@\d+ /.test(line))
		.map((line) => {
			const [n, , op] = line.trim().split(" ");
			return `${n} ${op}`;
		});
	// the nested graph's calls among the root's: 1 to 7, the delete last, in both
	expect(cliCalls).toEqual([
		"1 get",
		"2 put",
		"3 get",
		"4 put",
		"5 put",
		"6 delete",
		"7 delete",
	]);
	const rows = storeRowsOf(view);
	expect(opRowsOf(view, rows).map((each) => opLeadOf(each.op))).toEqual(
		cliCalls,
	);
	// w-0, written back as it was then deleted: removed, in both
	expect(lines).toContain(
		`  remove ${JSON.stringify(ns)} "w-0" (was ${JSON.stringify(w0)})`,
	);
	expect(
		rows.find((each) => (each as { key?: string }).key === "w-0")?.kind,
	).toBe("removed");
	expect(
		rows.find((each) => (each as { key?: string }).key === "w-2")?.kind,
	).toBe("added");
});
test("V2-3 parity: the page's status, read as /api/state reads it through the checkouts, says a hooked server's capture as bare gbench does", async () => {
	const saved = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-parity-home-"));
	try {
		const page = contextAt(
			folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
		);
		const checkouts: Checkouts = new Checkouts(page, (context, isFirst) =>
			startServerWatch(context, undefined, {
				attaches: true,
				defaults: () => !checkouts.several(),
				isFirst,
			}),
		);
		// left before the records close
		stops.unshift(() => checkouts.leaveAll());
		checkouts.resume(page.folder);
		const server = serveAgent("agent");
		stops.push(server.stop);
		// this process serves it, on a build's hook: its load mark
		const loaded = join(
			process.env.GBENCH_HOME as string,
			"capture",
			"0.0.2-0123456789ab",
			"loaded",
		);
		mkdirSync(loaded, { recursive: true });
		writeFileSync(join(loaded, String(process.pid)), "");
		const brief = await checkouts.answer(page.folder, "brief", (context) =>
			verbRoutes.brief(context, {
				verb: "brief",
				args: [server.url],
				flags: {},
				folder: page.folder,
			}),
		);
		const said = pageCliStatusOf(checkouts).servers[server.url];
		expect(said?.capture).toStartWith("capture on");
		parity(
			brief.text.split("\n"),
			"a hooked server's capture row",
			said?.capture,
		);
		parity(brief.text.split("\n"), "its state", said?.state);
	} finally {
		if (saved === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = saved;
	}
}, 60_000);

test("round 2: the switch and its line never disagree for a poll: a switch turned since the last read reads again", async () => {
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	const at = Date.now();
	expect(polledCliStatusOf(context, () => [], at).recording).toStartWith(
		"recording: off",
	);
	await verbRoutes.record(context, {
		verb: "record",
		args: ["on"],
		flags: { ok: "yes, record" },
		folder: context.folder,
	});
	expect(polledCliStatusOf(context, () => [], at + 100).recording).toBe(
		Recording.briefLine(context.records),
	);
});
test("round 2 parity: the stage's words and judge files waiting as the brief says them (V2-28, V2-29); can't tell in the CLI's word (V2-30)", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { Overview } = await import("../experiment/overview");
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { Compare } = await import("../compare");
	const shop = shopWith({ conversations: 24 });
	const line = shop.start();
	for (let i = 0; i < 300; i++) {
		await Bun.sleep(20);
		const running = shop.records.experiments.running();
		if (running && Compare.filesToJudge(shop.records, running.n).length) break;
	}
	const stage = Overview.of(shop.records).experiments[0]?.stage;
	const brief = experimentBriefLines(shop.records);
	parity(
		brief,
		"the stage's words and waiting",
		`${stage?.words} · ${stage?.waiting}`,
	);
	expect(stage?.words).toBe("original replayed");
	await shop.judged(line);
	const { resultOf } = (await import(
		pageExperimentAt("verdict-figures.ts")
	)) as { resultOf: (verdict: { standing: string }) => { word: string } };
	const { standingWordOf } = await import("@graph-bench/contracts");
	expect(resultOf({ standing: "no clear difference" }).word).toBe(
		standingWordOf({ standing: "no clear difference" } as never),
	);
}, 60_000);

test("m8: bare gbench with judge files waiting has the judging agent's line first in its next", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { Compare } = await import("../compare");
	const shop = shopWith({ conversations: 24 });
	const line = shop.start();
	for (let i = 0; i < 300; i++) {
		await Bun.sleep(20);
		const running = shop.records.experiments.running();
		if (running && Compare.filesToJudge(shop.records, running.n).length) break;
	}
	const brief = await verbRoutes.brief(
		{
			...shop.context,
			defaultServers: [],
			runningServers: () => Promise.resolve([]),
		} as InstanceContext,
		{ verb: "brief", args: [], flags: {}, folder: shop.folder },
	);
	expect(brief.next[0]).toBe("gbench judge");
	await shop.judged(line);
}, 60_000);

test("round 2 e2e: an app project with a server attached is said as bare gbench says it: no app project line", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(folderWith());
	const { lines, status } = await both(context, [server.url]);
	expect(lines.some((line) => line.startsWith("app project:"))).toBe(false);
	expect(status.appProject).toBeUndefined();
});

test("SH3-3 parity: the stage the page reads is the brief's, in the experiment's own numbering, no stale stop once the files are answered", async () => {
	const { shopWith, FILE, answerJudgeFile } = await import(
		"../experiment/shop.fixture"
	);
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { Halts } = await import("../experiment/halts");
	const { judgeVerbOf } = await import("../experiment/judge-verb");
	const { Compare } = await import("../compare");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const other = join(shop.folder, "other.yaml");
	writeFileSync(other, FILE);
	await shop.judged(shop.start({}, other));
	const stopped = await shop.tryIt(shop.worktree("b", "it comes Monday"));
	Halts.note(shop.records, "try", "gbench try b", stopped);
	const handed = await judgeVerbOf({ answerMs: 500, startMs: 100 })(
		shop.context,
	);
	for (const file of (handed.data as { files?: string[] }).files ?? [])
		answerJudgeFile(file);
	Compare.readJudgesNow(shop.records);
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: { n: number; stage: { words: string; halt?: unknown } }[];
	};
	const shown = page.experiments.find((each) => each.n === 2);
	expect(shown?.stage.halt).toBeUndefined();
	parity(
		experimentBriefLines(shop.records),
		"the running experiment's stage, in its own numbering",
		shown?.stage.words,
	);
}, 60_000);

test("SH3-4 parity: a graph's mark after an instance restart, its server kept: down while it was not reached, cleared once attached again up, as bare gbench says it up", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	await both(context, [server.url]);
	const { records } = context;
	// the restarted instance's first look did not reach it: its graphs marked down, as the watch marks them
	records.graphs.upsert({
		graphId: "agent",
		url: server.url,
		language: "js",
		state: "cant-reach",
	});
	records.servers.upsert({
		url: server.url,
		language: "js",
		state: "cant-reach",
	});
	records.activity.add({
		kind: "event",
		act: false,
		graphId: "agent",
		text: `can't reach ${server.url}`,
		mark: "down",
	});
	// it answers again and is attached again (the restart's own attach)
	await Discovery.open(records, context).attach(server.url, "attach");
	const brief = await both(context);
	parity(brief.lines, "its server up", brief.status.servers[server.url]?.state);
	const lastMark = records.activity
		.tail(50)
		.filter((row) => row.graphId === "agent" && row.mark !== undefined)
		.at(-1)?.mark;
	// the page's mark is the newest row's that sets one: none left down
	expect(lastMark).not.toBe("down");
}, 30_000);

test("SH3-4 parity: a restarted bench whose server stayed up clears its graphs' down marks at its first look, never a failed run's", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(
		folderWith(
			'{"node_version":"22","graphs":{"agent":"./g.ts:graph","other":"./o.ts:graph"}}',
		),
	);
	const { records } = context;
	// what the bench before left: the server and its graphs recorded up, a down mark from the moment it missed it, and
	// another graph's failed run
	records.servers.upsert({ url: server.url, language: "js", state: "up" });
	for (const graphId of ["agent", "other"])
		records.graphs.upsert({
			graphId,
			url: server.url,
			language: "js",
			state: "up",
		});
	records.activity.add({
		kind: "event",
		act: false,
		graphId: "agent",
		text: `can't reach ${server.url}: stopped, moved, or (JS) one graph failed to import; see its console · if it does not come back on its own, ask your agent to start it again`,
		mark: "down",
	});
	records.activity.add({
		kind: "event",
		act: false,
		graphId: "other",
		text: "run other/r2 failed: RuntimeError",
		mark: "down",
	});
	// this bench's first look at it: up
	await Discovery.open(records, context).viewNow();
	const markOf = (graphId: string) =>
		records.activity
			.tail(50)
			.filter((row) => row.graphId === graphId && row.mark !== undefined)
			.at(-1)?.mark;
	expect(markOf("agent")).not.toBe("down");
	expect(markOf("other")).toBe("down");
	const { lines, status } = await both(context);
	parity(lines, "its server up", status.servers[server.url]?.state);
}, 30_000);

test("SH3-4 after an upgrade: a down mark left in an older build's wording, or carrying markCause server-silent in any wording, is cleared at the first look", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const graphIds = ["older", "earlier", "caused", "failed"];
	const context = contextAt(
		folderWith(
			`{"node_version":"22","graphs":{${graphIds.map((id) => `"${id}":"./${id}.ts:graph"`).join(",")}}}`,
		),
	);
	const { records } = context;
	records.servers.upsert({ url: server.url, language: "js", state: "up" });
	for (const graphId of graphIds)
		records.graphs.upsert({
			graphId,
			url: server.url,
			language: "js",
			state: "up",
		});
	const leftBefore = [
		// 0.2.x's words, written before V3-13 gave a cause
		{ graphId: "older", text: `can't reach ${server.url}` },
		// this batch's earlier words
		{
			graphId: "earlier",
			text: `${server.url} not back · if it does not come back on its own, ask your agent to start it again`,
		},
		// a cause, in words no build of this one says
		{
			graphId: "caused",
			text: `${server.url} gone quiet`,
			markCause: "server-silent" as const,
		},
		{ graphId: "failed", text: "run failed/r1 failed: RuntimeError" },
	];
	for (const row of leftBefore)
		records.activity.add({ kind: "event", act: false, mark: "down", ...row });
	await Discovery.open(records, context).viewNow();
	const markOf = (graphId: string) =>
		records.activity
			.tail(50)
			.filter((row) => row.graphId === graphId && row.mark !== undefined)
			.at(-1)?.mark;
	expect(graphIds.map((id) => [id, markOf(id)])).toEqual([
		["older", null],
		["earlier", null],
		["caused", null],
		["failed", "down"],
	]);
}, 30_000);

test("SH3-13 parity: a hooked server with no capture file yet, its capture line one in bare gbench, doctor and the page's header (/api/state)", async () => {
	const saved = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-parity-home-"));
	try {
		const context = contextAt(
			folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
		);
		const server = serveAgent("agent");
		stops.push(server.stop);
		// this process serves it, on a build's hook: its load mark, and no graph call in its process yet
		const loaded = join(
			process.env.GBENCH_HOME as string,
			"capture",
			"0.0.2-0123456789ab",
			"loaded",
		);
		mkdirSync(loaded, { recursive: true });
		writeFileSync(join(loaded, String(process.pid)), "");
		const { lines, status } = await both(context, [server.url]);
		const { captureStatusWordsOf } = (await import(
			join(
				import.meta.dir,
				"..",
				"..",
				"..",
				"page",
				"src",
				"shell",
				"server-status-words.ts",
			)
		)) as {
			captureStatusWordsOf: (server: {
				capture?: string;
			}) => string | undefined;
		};
		// the page's header reads /api/state's server fields: a hooked server with no capture file yet, as the brief reads it
		const served = stateOf({
			records: context.records,
			discovery: Discovery.open(context.records, context),
			instance: { port: 0, startedAt: "", version: "" },
		}).servers.find((each) => each.url === server.url);
		expect(served?.capture).toBe("loaded");
		const page = captureStatusWordsOf(served ?? {});
		const cli = status.servers[server.url]?.capture;
		expect(cli).toStartWith(page as string);
		parity(lines, "a hooked server's capture line", cli);
		const home = dirname(
			dirname(dirname(context.records.project.recordsFolder)),
		);
		const told = doctorText(await doctor(context.folder, { home }));
		expect(told).toContain(page as string);
		for (const said of [cli, told, page])
			expect(said).not.toContain("no graph call yet");
	} finally {
		if (saved === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = saved;
	}
}, 60_000);

test("V3-1 parity: a graph up whose last run failed, its mark said 'last run failed' on the page, its server up as the CLI's show says", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	const { records } = context;
	// attached by bare gbench, as the walk did
	await both(context, [server.url]);
	// its last run ended in error: the mark its end leaves (see-graph#D28)
	records.runs.create({
		graphId: "agent",
		name: "r1",
		threadId: "t1",
		runId: "r1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		status: "error",
		startedAt: new Date().toISOString(),
	});
	records.activity.add({
		kind: "event",
		act: false,
		graphId: "agent",
		text: "run agent/r1 failed: RuntimeError",
		mark: "down",
	});
	const mark = records.activity
		.tail(50)
		.filter((row) => row.graphId === "agent" && row.mark !== undefined)
		.at(-1)?.mark;
	expect(mark).toBe("down");
	const { graphMarkWordsOf, notServedGraphsOf } = (await import(
		join(
			import.meta.dir,
			"..",
			"..",
			"..",
			"page",
			"src",
			"shell",
			"graph-mark-words.ts",
		)
	)) as {
		graphMarkWordsOf: (
			mark: string,
			graph: { name: string; state?: string },
			notServed: Set<string>,
		) => string;
		notServedGraphsOf: (state: unknown) => Set<string>;
	};
	const { lines, status } = await both(context);
	const state = {
		...stateOf({
			records,
			discovery: Discovery.open(records, context),
			instance: { port: 0, startedAt: "", version: "" },
		}),
		status,
	};
	const graph = state.servers
		.flatMap((each) => each.graphs)
		.find((each) => each.graph_id === "agent");
	expect(graph?.state).toBe("up");
	const page = graphMarkWordsOf(
		mark as string,
		graph ?? { name: "agent" },
		notServedGraphsOf(state),
	);
	expect(page).toBe("last run failed");
	expect(page).not.toContain("down");
	parity(lines, "its server up", status.servers[server.url]?.state);
	const shown = (
		await verbRoutes.show(context, {
			verb: "show",
			args: ["agent"],
			flags: {},
			folder: context.folder,
		})
	).text;
	expect(shown.split("\n")[0]).toMatch(/\bup$/);
}, 30_000);

test("D1-2 parity: a try stopped on judge files no agent took stands on the version it tried, never the original; show's state word is the page's, stopped", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { showExperiment } = await import("../experiment/show-verb");
	const { Overview } = await import("../experiment/overview");
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { Halts } = await import("../experiment/halts");
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	// no judging agent: the try stops after the shop's wait, its files left to judge
	const stopped = await shop.tryIt(shop.worktree("a", "it comes Monday"));
	Halts.note(shop.records, "try", "gbench try a", stopped);
	const [experiment] = Overview.of(shop.records).experiments;
	const halted = experiment?.versions.filter((each) => each.stage?.halt);
	expect(halted?.map(({ name }) => name)).toEqual(["v1"]);
	expect(experiment?.stage?.halt).toBeDefined();
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: [],
		flags: {},
		folder: shop.folder,
	}).text;
	// one state word: the page's stage says stopped, show's head the same
	expect(shown.split("\n")[0]).toMatch(/^exp:1 stopped: /);
	// the brief says it in the same word, with the cause the page's stage holds
	const brief = experimentBriefLines(shop.records).join("\n");
	expect(brief).toContain("experiment exp:1 stopped: ");
	expect(brief).toContain(`${experiment?.stage?.halt?.cause}`);
	// V5-m12: stopped said once, by the state word
	expect(
		brief
			.split("\n")
			.find((line) => line.startsWith("experiment exp:1"))
			?.match(/\bstopped\b/g)?.length,
	).toBe(1);
}, 60_000);

test("V5-2 parity: a version address its experiment doesn't hold, said alike by show and the page's version place (/api/experiments)", async () => {
	const { shopWith, FILE } = await import("../experiment/shop.fixture");
	const { showAnyVerb } = await import("./verb-forms");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const { versionMissOf } = await import("@graph-bench/contracts");
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const other = join(shop.folder, "other.yaml");
	writeFileSync(other, FILE);
	await shop.judged(shop.start({}, other));
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: Parameters<typeof versionMissOf>[0][];
	};
	for (const [n, typed] of [
		[2, "v1"],
		[1, "v7"],
	] as const) {
		const shown = page.experiments.find((each) => each.n === n);
		if (!shown) throw new Error(`no exp:${n} on the page`);
		const said = await showAnyVerb(shop.context, {
			verb: "show",
			args: [`exp:${n}/${typed}`],
			flags: {},
			folder: shop.folder,
		});
		parity(
			[said.text.split("\n")[0] ?? ""],
			`exp:${n}/${typed} not held`,
			versionMissOf(shown, typed),
		);
	}
}, 60_000);

test("SH3-10 parity: a comparison before judging, each question's result on the page in the words show says it under", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { showExperiment } = await import("../experiment/show-verb");
	const { Compare } = await import("../compare");
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const line = shop.tryIt(shop.worktree("a", "Monday it comes, thank you"));
	let state: ReturnType<typeof Compare.stateOf>;
	for (let i = 0; i < 300 && !state; i++) {
		await Bun.sleep(20);
		const running = shop.records.experiments.running();
		if (!running) continue;
		const comparison = shop.records.comparisons.of(running.n).at(-1);
		if (
			comparison?.setup.b === "v1" &&
			Compare.filesToJudge(shop.records, running.n).length
		)
			state = Compare.stateOf(shop.records, comparison.n);
	}
	if (!state) throw new Error("no comparison waiting for its judges");
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	}).text.split("\n");
	const { noResultWordsOf, resultOf } = (await import(
		pageExperimentAt("verdict-figures.ts")
	)) as {
		noResultWordsOf: (verdict: object) => string;
		resultOf: (verdict: object) => { word: string };
	};
	/** The label show says a question under (`to judge`, `no loss seen`), and its text after the name. */
	const cliOf = (reading: string) => {
		const at = shown.findIndex(
			(each) =>
				each.includes(` ${reading}: `) ||
				(each.startsWith("  to judge ") &&
					each.trim().split(/ {2,}/)[1]?.split(", ").includes(reading)),
		);
		const label = shown
			.slice(0, at + 1)
			.map((each) => /^ {2}(\S.*?) {2,}/.exec(each)?.[1])
			.findLast(Boolean);
		return { label, text: shown[at]?.split(`${reading}: `)[1] };
	};
	const unjudged = state.verdicts.filter(
		(each) => each.standing === "not judged yet",
	);
	expect(unjudged.length).toBeGreaterThan(0);
	for (const verdict of state.verdicts) {
		const cli = cliOf(verdict.reading);
		const page =
			verdict.standing === "not judged yet"
				? noResultWordsOf(verdict)
				: resultOf(verdict).word;
		// V6-1: one not judged yet is named under show's `to judge`, the page's words the same
		expect({ reading: verdict.reading, page }).toEqual({
			reading: verdict.reading,
			page: cli.label as string,
		});
	}
	await shop.judged(line);
}, 60_000);

test("V3-3 parity: a server that flapped, a check answered after another marked it down: bare gbench, the records doctor and the page read, and the graph's mark agree it is up", async () => {
	const agent = serveAgent("agent");
	stops.push(agent.stop);
	// the agent server behind a door that answers /ok as the flap did: once late, three times failing, then at once
	let oks: number | undefined;
	const door = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(request) {
			const { pathname, search } = new URL(request.url);
			if (pathname === "/ok" && oks !== undefined) {
				oks += 1;
				if (oks === 1) await Bun.sleep(600);
				else if (oks <= 4) return new Response("down", { status: 500 });
			}
			return fetch(`${agent.url}${pathname}${search}`, {
				method: request.method,
				headers: request.headers,
				body: request.method === "GET" ? undefined : await request.text(),
			});
		},
	});
	stops.push(() => door.stop(true));
	const url = `http://127.0.0.1:${door.port}`;
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	const { records } = context;
	await both(context, [url]);
	const discovery = Discovery.open(records, context);
	oks = 0;
	// the watch's check, sent first and answered last; briefs' sent after it find the server failing, then down
	const watched = discovery.check(url);
	await Bun.sleep(50);
	for (const _ of [1, 2, 3])
		await discovery.check(url, Number.MAX_SAFE_INTEGER);
	expect(records.servers.list().find((row) => row.url === url)?.state).toBe(
		"unhealthy",
	);
	await watched;
	const { lines, status } = await both(context);
	parity(lines, "its server up", status.servers[url]?.state);
	// what doctor reads as "the running bench says", and the page's server, from the same records
	expect(records.servers.list().find((row) => row.url === url)?.state).toBe(
		"up",
	);
	const served = stateOf({
		records,
		discovery,
		instance: { port: 0, startedAt: "", version: "" },
	}).servers.find((each) => each.url === url);
	expect(served?.up).toBe(true);
	const mark = records.activity
		.tail(50)
		.filter((row) => row.graphId === "agent" && row.mark !== undefined)
		.at(-1)?.mark;
	expect(mark).not.toBe("down");
}, 30_000);

test("V3-13 parity: a graph with runs whose server stopped answering: its mark says the server's silence on the page, never 'last run failed', as the CLI says its server is not up", async () => {
	const agent = serveAgent("agent");
	stops.push(agent.stop);
	// the agent server behind a door whose /ok fails once told to, as a server busy restarting
	let failing = false;
	const door = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(request) {
			const { pathname, search } = new URL(request.url);
			if (pathname === "/ok" && failing)
				return new Response("down", { status: 500 });
			return fetch(`${agent.url}${pathname}${search}`, {
				method: request.method,
				headers: request.headers,
				body: request.method === "GET" ? undefined : await request.text(),
			});
		},
	});
	stops.push(() => door.stop(true));
	const url = `http://127.0.0.1:${door.port}`;
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	const { records } = context;
	await both(context, [url]);
	records.runs.create({
		graphId: "agent",
		name: "r1",
		threadId: "t1",
		runId: "r1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		status: "success",
		startedAt: new Date().toISOString(),
	});
	const discovery = Discovery.open(records, context);
	failing = true;
	for (const _ of [1, 2, 3])
		await discovery.check(url, Number.MAX_SAFE_INTEGER);
	const marked = records.activity
		.tail(50)
		.filter((row) => row.graphId === "agent" && row.mark !== undefined)
		.at(-1);
	expect(marked).toMatchObject({ mark: "down", markCause: "server-silent" });
	const { lines, status } = await both(context);
	const cli = status.servers[url]?.state;
	expect(cli).not.toMatch(/\bup$/);
	parity(lines, "its server not up", cli);
	const { graphMarkWordsOf, notServedGraphsOf } = (await import(
		join(
			import.meta.dir,
			"..",
			"..",
			"..",
			"page",
			"src",
			"shell",
			"graph-mark-words.ts",
		)
	)) as {
		graphMarkWordsOf: (
			mark: string,
			graph: { name: string; state?: string; runCount?: number },
			notServed: Set<string>,
			markCause?: string,
		) => string;
		notServedGraphsOf: (state: unknown) => Set<string>;
	};
	const state = {
		...stateOf({
			records,
			discovery,
			instance: { port: 0, startedAt: "", version: "" },
		}),
		status,
	};
	const graph = state.servers
		.flatMap((each) => each.graphs)
		.find((each) => each.graph_id === "agent");
	// as read now, and as a page still holding the state it read before the silence (its poll backing off)
	for (const read of [graph, { ...graph, state: "up", runCount: 1 }]) {
		const page = graphMarkWordsOf(
			marked?.mark as string,
			{ name: "agent", ...read },
			notServedGraphsOf(state),
			marked?.markCause,
		);
		expect(page).not.toContain("failed");
		expect(["not served now", "its server did not answer"]).toContain(page);
	}
}, 30_000);

test("V4-1 parity: a Python graph's store gap said alike by show --store, the page's store read, record's pool line and doctor", async () => {
	const context = contextAt(
		folderWith(
			'{"python_version":"3.11","graphs":{"agent_py":"./agent.py:graph"}}',
		),
	);
	const { records } = context;
	records.runs.create({
		graphId: "agent_py",
		name: "r1",
		runId: "py-run-1",
		threadId: "t",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
	});
	const gap = pythonStoreGapOf(["agent_py"]);
	const shown = await verbRoutes.show(context, {
		verb: "show",
		args: ["agent_py/r1"],
		flags: { store: true },
		folder: context.folder,
	});
	expect(shown.text).toContain(gap);
	// the page's Store tool says the view's `uncaptured`, never "No store call in this run."
	const view = (await storeResponse(records, {
		graphId: "agent_py",
		run: "r1",
	}).json()) as StoreView;
	expect(view.uncaptured).toBe(gap);
	const pooled = Recording.poolGraphsOf(records).find(
		(row) => row.graph === "agent_py",
	);
	expect(pooled?.unkept?.why).toBe(gap);
	const home = dirname(dirname(dirname(records.project.recordsFolder)));
	expect(doctorText(await doctor(context.folder, { home }))).toContain(gap);
}, 30_000);

test("V3-2c parity: a server set for capture on this build's hook whose process never loaded it, said alike in bare gbench, doctor and the page's header (/api/state), never 'capture on'", async () => {
	const saved = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-parity-home-"));
	try {
		const folder = folderWith(
			'{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}',
		);
		const context = contextAt(folder);
		// the env file names a marking build's hook; this process serves the server and left no load mark
		const hookFile = join(
			process.env.GBENCH_HOME as string,
			"capture",
			"0.0.2-0123456789ab",
			"node",
			"capture.mjs",
		).replaceAll("\\", "/");
		writeFileSync(
			join(folder, ".env"),
			`NODE_OPTIONS=--import "file:///${hookFile}"\nGBENCH_CAPTURE_DIR=${context.records.project.captureFolder}\n`,
		);
		const server = serveAgent("agent");
		stops.push(server.stop);
		const { lines, status } = await both(context, [server.url]);
		const { captureStatusWordsOf } = (await import(
			join(
				import.meta.dir,
				"..",
				"..",
				"..",
				"page",
				"src",
				"shell",
				"server-status-words.ts",
			)
		)) as {
			captureStatusWordsOf: (server: {
				capture?: string;
			}) => string | undefined;
		};
		const served = stateOf({
			records: context.records,
			discovery: Discovery.open(context.records, context),
			instance: { port: 0, startedAt: "", version: "" },
		}).servers.find((each) => each.url === server.url);
		expect(served?.capture).toBe("not-loaded");
		const page = captureStatusWordsOf(served ?? {});
		const cli = status.servers[server.url]?.capture;
		expect(cli).toStartWith(page as string);
		parity(lines, "a server that never loaded the hook", cli);
		const home = dirname(
			dirname(dirname(context.records.project.recordsFolder)),
		);
		const told = doctorText(await doctor(context.folder, { home }));
		expect(told).toContain(page as string);
		expect(page).toBe(
			"capture set, but this server never loaded the hook: restart it with the hook's variables set",
		);
		for (const said of [cli, told, page])
			expect(said).not.toContain("capture on · no graph call");
	} finally {
		if (saved === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = saved;
	}
}, 60_000);

test("final-walk parity: the budget's spend, kept after purges or counted from $0 since purge --all, said alike by bare gbench and the page (/api/state)", async () => {
	const context = contextAt(folderWith());
	setCap(context.records, 5, "five dollars", "2026-12-22T20:00:00.000Z");
	const pageState = () =>
		stateOf({
			records: context.records,
			discovery: Discovery.open(context.records, context),
			instance: { port: 0, startedAt: "", version: "" },
		});
	const said = async () => {
		const { lines } = await both(context);
		const { spending } = pageState();
		const words = spendKeptWordsOf(spending as ProjectSpending);
		parity(lines, "the budget's spend", words);
		return words;
	};
	expect(await said()).toBe("kept after purges");
	await purgeVerb(context, {
		verb: "purge",
		args: [],
		flags: { all: true, ok: "delete it all" },
		folder: context.folder,
	});
	expect(pageState().spending?.countedFrom).toEqual(expect.any(String));
	expect(await said()).toBe("counted from $0 since purge --all");
});

test("SQ13 P7 parity (sequential-testing#D16): the budget, no cap, under, near and over it, said by gbench budget in the words the page's corner draws from /api/state", async () => {
	const context = contextAt(folderWith());
	const pageWords = () => {
		const { spending } = stateOf({
			records: context.records,
			discovery: Discovery.open(context.records, context),
			instance: { port: 0, startedAt: "", version: "" },
		});
		// as the page's BudgetLine reads it: no cap set, nothing paid was sent
		return budgetLineWordsOf({
			spent: spending?.spent.total ?? 0,
			cap: spending?.cap.dollars,
		}).words;
	};
	const cliSays = async () =>
		(
			await budgetVerb(context, {
				verb: "budget",
				args: [],
				flags: {},
				folder: context.folder,
			})
		).text;
	const said = async () => {
		const words = pageWords();
		expect(await cliSays()).toStartWith(words);
		return words;
	};
	expect(await said()).toBe("no cap set");
	// a $0 cap: nothing paid is sent, never near it
	setCap(context.records, 0, "nothing paid", "2026-12-22T19:00:00.000Z");
	expect(await said()).toBe("$0.00 of $0.00 · nothing paid is sent");
	setCap(context.records, 5, "five dollars", "2026-12-22T20:00:00.000Z");
	countUnkept(context.records, "experiments", 0.38);
	expect(await said()).toBe("$0.38 of $5.00");
	countUnkept(context.records, "experiments", 3.72);
	expect(await said()).toBe("$4.10 of $5.00 · near the cap");
	countUnkept(context.records, "experiments", 1.1);
	expect(await said()).toBe("$5.20 of $5.00 · over the cap");
});

test("V5-4 parity: a result on too few cases, said by show and on the page (/api/experiments) in the same words: can't tell and why", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { showExperiment } = await import("../experiment/show-verb");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const shop = shopWith({ conversations: 5 });
	await shop.judged(shop.start());
	// --full: past the stop before wave 0 that 5 conversations meet, so there is a result to read
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you"), {
			full: true,
		}),
	);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	}).text.split("\n");
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: {
			comparisons: { b: string; set?: string; verdicts: OverviewVerdict[] }[];
		}[];
	};
	const verdicts =
		// newest first: the round's whole read, not a wave's on the way
		page.experiments[0]?.comparisons.find(
			(each) => each.b === "v1" && !each.set,
		)?.verdicts ?? [];
	const { resultOf } = (await import(
		pageExperimentAt("verdict-figures.ts")
	)) as {
		resultOf: (verdict: OverviewVerdict) => { word: string };
	};
	const few = verdicts.filter((each) => each.standing === "too few cases");
	expect(few.length).toBeGreaterThan(0);
	/** The label show says a question under (`can't tell`), and its text after the name. */
	const cliOf = (reading: string) => {
		const at = shown.findIndex(
			(each) =>
				each.includes(` ${reading}: `) ||
				(each.startsWith("  to judge ") &&
					each.trim().split(/ {2,}/)[1]?.split(", ").includes(reading)),
		);
		const label = shown
			.slice(0, at + 1)
			.map((each) => /^ {2}(\S.*?) {2,}/.exec(each)?.[1])
			.findLast(Boolean);
		return { label, text: shown[at]?.split(`${reading}: `)[1] };
	};
	for (const verdict of few) {
		expect({
			reading: verdict.reading,
			label: resultOf(verdict).word as string | undefined,
			text: tooFewWordsOf(verdict),
		}).toEqual({ reading: verdict.reading, ...cliOf(verdict.reading) });
		expect(tooFewWordsOf(verdict)).toEndWith("; a result needs 6");
	}
}, 60_000);

test("item-4 parity: a verdict on conversations held back counts conversations on the page's line as show counts them, in the unit its comparison's state gives", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const { aimWordsOf } = (await import(
		pageExperimentAt("verdict-line.tsx")
	)) as { aimWordsOf: (verdict: OverviewVerdict) => string | undefined };
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", "Monday it comes, thank you");
	await shop.judged(shop.tryIt(worktree));
	const finished = await shop.judged(shop.finish(worktree));
	// m11: show counts those held back in conversations
	expect(finished.text).toContain(
		"says when: better · 8 of 8 conversations up",
	);
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: {
			comparisons: { b: string; set?: string; verdicts: OverviewVerdict[] }[];
		}[];
	};
	const comparisons = page.experiments[0]?.comparisons ?? [];
	const heldBack = comparisons
		.find((each) => each.b === "v1" && each.set === "test")
		?.verdicts.find((each) => each.reading === "says when");
	const workedOn = comparisons
		.find((each) => each.b === "v1" && !each.set)
		?.verdicts.find((each) => each.reading === "says when");
	expect(heldBack?.unit).toBe("conversation");
	expect(workedOn?.unit).toBe("case");
	// before: the page said `8 of 8 cases better` wherever n and the cases were as many
	expect(aimWordsOf(heldBack as OverviewVerdict)).toStartWith(
		"8 of 8 conversations better on says-when, sure",
	);
}, 60_000);

test("item-4 parity: every output the same, said in show's words on the page's line, brief or whole", async () => {
	const { aimWordsOf } = (await import(
		pageExperimentAt("verdict-line.tsx")
	)) as {
		aimWordsOf: (verdict: OverviewVerdict, isBrief?: boolean) => string;
	};
	const tied = {
		reading: "kind",
		grader: "pairwise",
		standing: "tied",
		n: 6,
		cases: 6,
		unit: "case",
		moved: { up: 0, down: 0 },
		identicalCases: { count: 6, of: 6 },
	} as const;
	const cli = verdictWordsOf(tied, { counted: () => "" });
	expect(cli).toBe(identicalOutputsWordsOf({ count: 6, of: 6 }));
	expect(aimWordsOf(tied)).toBe(`same on kind: ${cli}`);
	// before: `same on kind: the outputs were identical`
	expect(aimWordsOf(tied, true)).toBe(
		"same on kind: the same output on every case",
	);
	expect(
		verdictWordsOf(
			{ ...tied, identicalCases: undefined },
			{ counted: () => "" },
		),
	).toBe("the same output on every case");
});

test("C3-2-13 parity: a version that gave the original's outputs: show and the page's verdict (/api/experiments) carry the same count, said in the one sentence", async () => {
	const { shopWith, MODEL } = await import("../experiment/shop.fixture");
	const { showExperiment } = await import("../experiment/show-verb");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const shop = shopWith();
	await shop.judged(shop.start());
	// reply.txt changed, the words said not: the version's outputs are the original's
	// --full: read on every case, not stopped once better is out of reach
	await shop.judged(
		shop.tryIt(shop.worktree("a", `thank you, it comes Monday by ${MODEL}`), {
			full: true,
		}),
	);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	}).text;
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: {
			comparisons: { b: string; set?: string; verdicts: OverviewVerdict[] }[];
		}[];
	};
	const verdicts =
		// newest first: the round's whole read, not a wave's on the way
		page.experiments[0]?.comparisons.find(
			(each) => each.b === "v1" && !each.set,
		)?.verdicts ?? [];
	const same = verdicts.filter((each) => each.identicalCases);
	expect(same.map((each) => each.reading)).toEqual(["says when", "kind"]);
	for (const verdict of same) {
		expect(verdict.identicalCases).toEqual({ count: 6, of: 6 });
		expect(shown).toContain(
			`${verdict.reading}: ${identicalOutputsWordsOf(verdict.identicalCases as { count: number; of: number })}`,
		);
	}
}, 60_000);

test("V5-9 parity: a start that gave up on its judge files, no judging agent: the list row says them waiting as bare gbench and the experiment page do", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const shop = shopWith({ conversations: 24 });
	// no judging agent: start stops after the shop's wait, its files left to judge
	await shop.start();
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: (ExperimentLine & { versions: unknown[] })[];
	};
	const [line] = page.experiments;
	if (!line) throw new Error("no experiment");
	const { listedStageOf } = (await import(
		pageExperimentAt("project-list.tsx")
	)) as {
		listedStageOf: (line: ExperimentLine) => ExperimentLine["stage"];
	};
	// nothing under way and no halt: the waiting files alone keep the stage in the row
	expect({ doing: line.doing, halt: line.stage?.halt }).toEqual({
		doing: undefined,
		halt: undefined,
	});
	const listed = listedStageOf(line);
	expect(listed?.waiting).toMatch(/^\d+ judge files? waiting: gbench judge$/);
	// the experiment page reads the same experiment's stage
	expect(listed).toEqual(line.stage);
	parity(
		experimentBriefLines(shop.records),
		"the stage and its judge files waiting, after start gave up",
		`${listed?.words} · ${listed?.waiting}`,
	);
}, 60_000);

test("V4-5 parity: the seed's counts, an item taken under a subtree among them, said alike by show --store and the page's Store facts, its list adding up to its count", async () => {
	const view = storeViewOf(
		{
			namespaces: [["profile", "u1"], ["documents"]],
			items: [
				{ namespace: ["profile", "u1"], key: "note", value: 1 },
				{ namespace: ["profile", "thread", "conv-2"], key: "offer", value: 2 },
			],
		},
		[],
	);
	const { seedWordsOf } = (await import(pageStoreAt)) as PageStore;
	const lines = storeViewLines(view);
	expect(lines[0]).toBe(`seed: ${seedWordsOf(view)}`);
	expect(seedWordsOf(view)).toBe("3 namespaces, 2 items");
	const listed = lines.slice(1, 1 + view.seedNamespaces.length);
	expect(listed).toContain('  ["profile","thread","conv-2"] 1 item');
	expect(view.seedNamespaces.reduce((sum, { size }) => sum + size, 0)).toBe(
		view.seed.length,
	);
});

test("V3-10 parity: a run's and a call's cost said alike by show --cost and the page's columns (Calls, Cost, Cache): `< $0.0001` under a hundredth of a cent, two figures above", () => {
	for (const amount of [0.000005, 0.000014, 0.00003, 0.0001, 0.00015]) {
		const page = columnDollarsText(amount, columnDecimalsOf([amount]));
		expect(page).toBe(costText(amount));
		expect(page).toBe(
			callCostText({ cost: amount } as Parameters<typeof callCostText>[0]),
		);
	}
	expect(
		columnDollarsText(0.000014, columnDecimalsOf([0.000014, 0.00003])),
	).toBe(costText(0.000014));
});

test("T144, V5-m6, T150 parity: judging's count, rate and time left, from the records' times, said alike by the brief (try's progress the same stage words), show exp:N and the page's stage (/api/experiments), read at other moments", async () => {
	const { setSystemTime } = await import("bun:test");
	const { shopWith, answerJudgeFile } = await import(
		"../experiment/shop.fixture"
	);
	const { Overview } = await import("../experiment/overview");
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { judgeVerbOf } = await import("../experiment/judge-verb");
	const { Compare } = await import("../compare");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const line = shop.tryIt(shop.worktree("a", "Monday it comes, thank you"));
	let files: string[] = [];
	for (let i = 0; i < 300 && !files.length; i++) {
		await Bun.sleep(20);
		const running = shop.records.experiments.running();
		files = running ? Compare.filesToJudge(shop.records, running.n) : [];
	}
	await judgeVerbOf({ answerMs: 500, startMs: 100 })(shop.context);
	// read from the judge files drawn, on the fixture's clock its records keep
	const t0 = Date.parse(
		Overview.stageNow(shop.records)?.times?.at(-1)?.startedAt as string,
	);
	const said: string[] = [];
	try {
		// a judge file answered every 40 s, the stage read at each: the rate comes once a minute of answers tells it
		for (const [at, file] of files.slice(0, -1).entries()) {
			setSystemTime(new Date(t0 + (at + 1) * 40_000));
			answerJudgeFile(file);
			Compare.readJudgesNow(shop.records);
			said.push(Overview.stageNow(shop.records)?.words ?? "");
		}
		const page = (await experimentsOverviewResponse(shop.records).json()) as {
			experiments: {
				stage: {
					words: string;
					waiting?: string;
					times?: { left?: { words: string; how: string } }[];
				};
			}[];
		};
		const stage = page.experiments.at(-1)?.stage;
		const words = stage?.words;
		// the wave under way named, its own count (SQ6)
		expect(said[0]).toMatch(
			/^judging v1 · (quick look|wave \d of \d) · \d+ of \d+ judgments, /,
		);
		expect(words).toMatch(
			/^judging v1 · (quick look|wave \d of \d) · \d+ of \d+ judgments, (about \d+ min|under a minute) left$/,
		);
		// T150: the page's tooltip words, the stage's own time left and how it was told
		const left = stage?.times?.at(-1)?.left;
		expect(words).toEndWith(`, ${left?.words}`);
		expect(left?.how).toMatch(/^\d+ judgments? to go at [\d.]+ a minute \(/);
		// V5-m6: the CLI read half a minute after the page, at the same count, says the same
		setSystemTime(new Date(Date.now() + 30_000));
		const brief = experimentBriefLines(shop.records).find((line) =>
			line.startsWith("experiment exp:"),
		);
		const escaped = (text = "") =>
			text.replace(/[.*+?^${}()|[\]\\/~]/g, "\\$&");
		// the brief: the stage's words, its time so far (T149), its judge files waiting
		expect(brief).toMatch(
			new RegExp(
				`^experiment exp:\\d+ running: ${escaped(words)} · (under a minute|\\d+ min|\\d+ h( \\d+ min)?) so far · ${escaped(stage?.waiting)}$`,
			),
		);
		// show exp:N says the same time left, with how it was told
		const { showExperiment } = await import("../experiment/show-verb");
		const shown = showExperiment(shop.context, {
			verb: "show",
			args: [],
			flags: {},
			folder: shop.folder,
		}).text;
		expect(shown).toContain(` · ${left?.words}: ${left?.how}`);
	} finally {
		setSystemTime();
	}
	for (const file of files.slice(-1)) answerJudgeFile(file);
	await line;
}, 60_000);

test("V3-4 parity: a hooked server's capture line names its hook's build alike in bare gbench, the page's status and doctor", async () => {
	const saved = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-parity-home-"));
	try {
		const context = contextAt(
			folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
		);
		// the server is this process's: it carries this build's hook load mark, as a hooked server's does
		const loaded = join(
			dirname(dirname(captureHookPaths().nodeHook)),
			"loaded",
		);
		mkdirSync(loaded, { recursive: true });
		writeFileSync(join(loaded, String(process.pid)), "");
		const server = serveAgent("agent");
		stops.push(server.stop);
		const { lines, status } = await both(context, [server.url]);
		const cli = status.servers[server.url]?.capture;
		expect(cli).toEndWith(" · this build");
		parity(lines, "a hooked server's capture", cli);
		const home = dirname(
			dirname(dirname(context.records.project.recordsFolder)),
		);
		const told = doctorText(await doctor(context.folder, { home }));
		expect(told.split("\n").map((line) => line.trim())).toContain(
			cli as string,
		);
	} finally {
		if (saved === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = saved;
	}
}, 60_000);

test("V3-6 parity: a Python project's store capture line says the store hook's gap alike in bare gbench's header, the page's status and doctor", async () => {
	const context = contextAt(
		folderWith(
			'{"python_version":"3.11","graphs":{"agent_py":"./agent.py:graph"}}',
		),
	);
	const gap = pythonStoreGapOf(["agent_py"]);
	const { lines, status } = await both(context);
	expect(lines[0]).toEndWith(` · ${gap}`);
	expect(lines[0]).toEndWith(status.storeCapture);
	const home = dirname(dirname(dirname(context.records.project.recordsFolder)));
	const told = doctorText(await doctor(context.folder, { home }));
	expect(told.split("\n")).toContain(status.storeCapture);
}, 30_000);

test("F-status: bare gbench exits 5 while an attached server can't be reached, as doctor does, and offers doctor, never a re-attach of it", async () => {
	const server = serveAgent("agent");
	const folder = folderWith(
		'{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}',
	);
	const first = contextAt(folder);
	const home = dirname(dirname(dirname(first.records.project.recordsFolder)));
	const brief = (context: InstanceContext, args: string[] = []) =>
		verbRoutes.brief(context, {
			verb: "brief",
			args,
			flags: {},
			folder,
		});
	expect((await brief(first, [server.url])).exit).toBe(0);
	server.stop();
	first.records.close();
	// a bench started since: no answer of it remembered, so it is said can't reach, not reloading
	const records = Records.open(folder, { home, clock: () => new Date() });
	stops.push(() => records.close());
	const down = await brief({ ...first, records });
	expect(down.exit).toBe(5);
	expect(down.next).not.toContain(`gbench attach ${server.url}`);
	expect(down.next).toContain(`gbench doctor --url ${server.url}`);
	expect((await doctor(folder, { home })).anyServerDown).toBe(true);
}, 30_000);

test("CL-1 parity: a version mid-replay is named one way, the experiment's own: bare gbench, the page's experiment and its version's stage track, show exp:N, a held line's said words, the version's show", async () => {
	const { shopWith, FILE } = await import("../experiment/shop.fixture");
	const { Overview } = await import("../experiment/overview");
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const { inOwnNumbers } = await import("../experiment");
	const shop = shopWith({ conversations: 6 });
	await shop.judged(shop.start());
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday it comes")));
	await shop.judged(shop.tryIt(shop.worktree("b", "it comes on Monday")));
	const other = join(shop.folder, "other.yaml");
	writeFileSync(other, FILE);
	await shop.judged(shop.start({}, other));
	// the project keeps it as v3, exp:2 tried it first: v1 there (T16)
	let brief: string[] = [];
	let page: Response | undefined;
	let experimentShow: Promise<string> | undefined;
	// a held line (`try --wait`, `working`) says the stage's words through the verb's own numbering
	const heldSaid: string[] = [];
	const { answerOf } = await import("../lib/verb-answers");
	const heldLine = inOwnNumbers(async (context) => {
		context.say?.(Overview.stageNow(shop.records)?.words ?? "");
		return answerOf(context, "try", "", [], 0);
	});
	const showOf = (args: string[]) =>
		verbRoutes
			.show(shop.context as InstanceContext, {
				verb: "show",
				args,
				flags: {},
				folder: shop.folder,
			})
			.then((answer) => answer.text);
	shop.ways.onReplay = () => {
		if (page) return;
		const words = Overview.stageNow(shop.records)?.words ?? "";
		if (
			!words.startsWith("replaying v") ||
			words.startsWith("replaying v1 · 0 ")
		)
			return;
		brief = experimentBriefLines(shop.records);
		page = experimentsOverviewResponse(shop.records);
		experimentShow = showOf(["exp:2"]);
		void heldLine(
			{ ...shop.context, say: (line: string) => heldSaid.push(line) },
			{ verb: "try", args: [], flags: {}, folder: shop.folder },
		);
	};
	await shop.judged(shop.tryIt(shop.worktree("c", "it comes Monday, thanks")));
	const pageRead = (await (page as Response).json()) as {
		experiments: {
			n: number;
			stage?: { words: string };
			versions: {
				name: string;
				progress?: unknown;
				stage?: { words: string };
			}[];
		}[];
	};
	const experiment = pageRead.experiments.find((each) => each.n === 2);
	const words = experiment?.stage?.words;
	expect(words).toStartWith("replaying v1 · ");
	parity(
		brief,
		"the version being replayed, in its experiment's numbering",
		words,
	);
	expect(brief.join("\n")).not.toContain("v3");
	// the version's own stage track on the page, under its own name: the one in progress (W-16: the others keep where
	// their records stand)
	const track = experiment?.versions.find((each) => each.progress);
	expect(track?.name).toBe("v1");
	expect(track?.stage?.words).toStartWith("replaying v1 · ");
	expect(heldSaid).toHaveLength(1);
	expect(heldSaid[0]).toStartWith("replaying v1 · ");
	expect(await experimentShow).toContain("now: replaying v1 · ");
	// the name the status line said opens that version, said as the status line says it
	const version = await showOf(["v1"]);
	expect(version).toContain("v1");
	expect(version).not.toMatch(/\bv3\b/);
}, 60_000);

test("W-3b parity: a stage of replays counts those in, never those in flight; once it has not moved for a minute, those in flight beside it, alike in bare gbench and the page", async () => {
	const { setSystemTime } = await import("bun:test");
	const { shopWith } = await import("../experiment/shop.fixture");
	const { Overview } = await import("../experiment/overview");
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const shop = shopWith({ conversations: 6 });
	await shop.judged(shop.start());
	// each replay of the version waits to be let through: those let through are in, the others in flight
	const gates: (() => void)[] = [];
	const made = shop.ways.sender;
	shop.ways.sender = (records, reach) => {
		const sender = made?.(records, reach) as NonNullable<typeof made> extends (
			...args: never[]
		) => infer S
			? S
			: never;
		return {
			...sender,
			replay: async (...args: Parameters<typeof sender.replay>) => {
				await new Promise<void>((pass) => gates.push(pass));
				return sender.replay(...args);
			},
		};
	};
	const inFlightOf = async (count: number) => {
		for (let i = 0; i < 300 && gates.length < count; i++) await Bun.sleep(10);
		expect(gates.length).toBe(count);
	};
	const line = shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	try {
		// the first alone, then four at once
		await inFlightOf(1);
		gates.shift()?.();
		await inFlightOf(4);
		gates.shift()?.();
		gates.shift()?.();
		// the quick look's last 3: it holds 6 replays in all
		await inFlightOf(3);
		const stage = () => Overview.of(shop.records).experiments[0]?.stage;
		// T150: the time left, from the records' times of the 3 in
		const counted = stage()?.words ?? "";
		expect(counted).toMatch(
			/^replaying v1 · quick look · 3 of 6 replays, (about \d+ min|under a minute) left$/,
		);
		setSystemTime(new Date(Date.now() + 4 * 60_000));
		const words = `${counted} · 3 in flight for 4 min`;
		const page = (await experimentsOverviewResponse(shop.records).json()) as {
			experiments: { stage: { words: string } }[];
		};
		expect(page.experiments[0]?.stage.words.startsWith(words)).toBe(true);
		// the brief: the page's words, then the stage's time so far (T149)
		const brief = experimentBriefLines(shop.records).find((each) =>
			each.startsWith("experiment exp:"),
		);
		expect({
			fact: "a stage's replays in, those in flight beside them",
			said: brief?.includes(`: ${page.experiments[0]?.stage.words} · `),
		}).toEqual({
			fact: "a stage's replays in, those in flight beside them",
			said: true,
		});
		expect(brief).toMatch(/ so far$/);
	} finally {
		setSystemTime();
		for (;;) {
			for (const pass of gates.splice(0)) pass();
			const settled = await Promise.race([
				line.then(() => true),
				Bun.sleep(20).then(() => false),
			]);
			if (settled) break;
		}
	}
}, 60_000);

test("T146 parity: where a pair's two judgments disagreed, show v1 counts it per question as the page's pairs (/api/comparisons) do, and show <case> names the two picks as the page's split cell does", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { showExperiment } = await import("../experiment/show-verb");
	const { comparisonDetailResponse } = await import("./comparison-route");
	// judges that pick the output shown first where they see nothing between the two: `kind` ties, so its two judgments disagree
	const shop = shopWith({ conversations: 12, firstOnTie: true });
	await shop.judged(shop.start());
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const show = (address: string) =>
		showExperiment(shop.context, {
			verb: "show",
			args: [address],
			flags: {},
			folder: shop.folder,
		}).text.split("\n");
	const comparison = shop.records.comparisons
		.of(1)
		.findLast((each) => each.setup.b === "v1");
	const detail = (await comparisonDetailResponse(
		shop.records,
		String(comparison?.n),
	).json()) as ComparisonDetail;
	const kind = disagreedCountOf(detail.pairs, "kind");
	expect(kind.disagreed).toBeGreaterThan(0);
	const versionLine = show("v1").find((each) => each.includes(" kind: "));
	parity(
		[versionLine ?? ""],
		"kind's disagreed count",
		disagreedCountWords(kind) ?? "",
	);
	// a question whose judgments never disagreed says nothing of it, on either side
	expect(disagreedCountWords(disagreedCountOf(detail.pairs, "says when"))).toBe(
		undefined,
	);
	expect(show("v1").join("\n")).not.toMatch(/says when: [^\n]*disagreed/);
	const split = detail.pairs.find((row) =>
		row.readings.some((each) => each.reading === "kind" && each.ordersDisagree),
	);
	const reading = split?.readings.find((each) => each.reading === "kind");
	if (!split || !reading) throw new Error("no pair whose judgments disagreed");
	const { pairAnswerOf } = (await import(
		pageExperimentAt("pair-answer.ts")
	)) as {
		pairAnswerOf: (
			reading: PairReadingSummary,
			a: string,
			b: string,
		) => { title: string };
	};
	const disagreed = disagreedWordsOf(reading, detail.a, detail.b);
	expect(disagreed).toBeDefined();
	expect(pairAnswerOf(reading, detail.a, detail.b).title).toContain(
		`${disagreed}`,
	);
	// V6-3: the two picks said once, in the one order, never also as a list that reads like a ranking
	expect(
		show(`v1/${split.case}`).find((each) => each.includes(" kind: ")),
	).toMatch(new RegExp(`^ {2}kind: ${disagreed}( · |$)`));
}, 60_000);

test("P5 parity (sequential-testing #D17): a case's business-case label, said alike by show <version>/<case>, its --json and the page's case head (/api/comparisons)", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { showExperiment } = await import("../experiment/show-verb");
	const { comparisonDetailResponse } = await import("./comparison-route");
	const shop = shopWith({ conversations: 6 });
	await shop.judged(shop.start());
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const comparison = shop.records.comparisons
		.of(1)
		.findLast((each) => each.setup.b === "v1");
	const detail = (await comparisonDetailResponse(
		shop.records,
		String(comparison?.n),
	).json()) as ComparisonDetail;
	const [first] = detail.cases;
	if (!first?.label) throw new Error("no labelled case on the page");
	// no tags program and no balance key: the fallback, its turn and what it was asked
	expect(first.label).toMatch(/^turn \d+ · "/);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: [`v1/${first.case}`],
		flags: {},
		folder: shop.folder,
	});
	expect(shown.text.split("\n")[0]).toContain(
		`v1/${first.case} · ${first.label} · replay`,
	);
	expect((shown.data as { label?: string }).label).toBe(first.label);
	const head = detail.conversationHeads?.find((each) =>
		each.cases.includes(first.case),
	);
	expect(head?.label).toBeDefined();
}, 60_000);

test("W-8, W-9 parity: a result inside the original's own spread, said by show and the version's line on the page in one set of words", async () => {
	const { Compare } = await import("../compare");
	const { aimWordsOf } = (await import(
		pageExperimentAt("verdict-line.tsx")
	)) as { aimWordsOf: (verdict: OverviewVerdict) => string | undefined };
	const inside = {
		reading: "holds-more-value",
		grader: "pairwise",
		standing: "no clear difference",
		n: 7,
		moved: { up: 4, down: 3 },
		winRate: { value: 0.58, low: 0.45, high: 0.75 },
		spread: { low: 0.51, high: 0.875 },
		withinSpread: true,
	} as const;
	const cli = Compare.spreadText(inside as never);
	expect(cli).toBe(
		"can't tell: +16 is inside the +2 to +75 the original scores against itself",
	);
	expect(aimWordsOf(inside as unknown as OverviewVerdict)).toBe(
		`4 of 7 cases better on holds-more-value, ${cli}`,
	);
});

/** sequential-testing SQ6: a shop whose experiment plans its waves at start, v1's round in waves recorded as begun now. */
async function shopInWaves() {
	const { shopWith } = await import("../experiment/shop.fixture");
	const shop = shopWith({ conversations: 6 });
	await shop.judged(shop.start());
	const plan = shop.records.experiments.get(1)?.setup.waves?.conversations;
	expect(plan?.length).toBeGreaterThan(1);
	const begun = {
		wave0: [],
		tries: [{ at: new Date().toISOString() }],
		done: [],
	};
	shop.records.experiments.round(1, "v1", begun);
	return { shop, plan: plan ?? [], begun };
}

test("SQ6 P1 parity: a round's stage words with its wave, said alike by bare gbench, show exp:N's now: and the page's stage", async () => {
	const { Overview } = await import("../experiment/overview");
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { showExperiment } = await import("../experiment/show-verb");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const { shop } = await shopInWaves();
	// v1's replays let through one at a time, so the line is read mid-way
	const gates: (() => void)[] = [];
	const made = shop.ways.sender;
	shop.ways.sender = (records, reach) => {
		const sender = made?.(records, reach) as ReturnType<
			NonNullable<typeof made>
		>;
		return {
			...sender,
			replay: async (...args: Parameters<typeof sender.replay>) => {
				await new Promise<void>((pass) => gates.push(pass));
				return sender.replay(...args);
			},
		};
	};
	const line = shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	try {
		for (let i = 0; i < 300 && gates.length < 1; i++) await Bun.sleep(10);
		gates.shift()?.();
		for (let i = 0; i < 300 && gates.length < 2; i++) await Bun.sleep(10);
		const words = Overview.stageNow(shop.records)?.words ?? "";
		expect(words).toMatch(
			/^replaying v1 · (quick look|wave \d of \d) · \d+ of \d+ replays/,
		);
		const page = (await experimentsOverviewResponse(shop.records).json()) as {
			experiments: { stage: { words: string; wave?: unknown } }[];
		};
		expect(page.experiments[0]?.stage.words).toBe(words);
		expect(page.experiments[0]?.stage.wave).toMatchObject({
			k: expect.any(Number),
		});
		expect(
			experimentBriefLines(shop.records).find((each) =>
				each.startsWith("experiment exp:1"),
			),
		).toContain(words);
		const shown = showExperiment(shop.context, {
			verb: "show",
			args: ["exp:1"],
			flags: {},
			folder: shop.folder,
		}).text;
		expect(shown).toContain(`  now: ${words}`);
	} finally {
		for (let i = 0; i < 2000; i++) {
			for (const pass of gates.splice(0)) pass();
			const settled = await Promise.race([
				line.then(() => true),
				Bun.sleep(20).then(() => false),
			]);
			if (settled) break;
		}
	}
}, 60_000);

test("SQ6 P4 parity: a stopped round's wave tallies and its not-replayed words, said alike by show exp:N's round lines and the page's RoundView", async () => {
	const { showExperiment } = await import("../experiment/show-verb");
	const { notReplayedWordsOf } = await import("@graph-bench/contracts");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const { shop, plan, begun } = await shopInWaves();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const whole = shop.records.comparisons
		.of(1)
		.findLast(({ setup }) => setup.b === "v1" && setup.a !== "v1");
	const at = new Date().toISOString();
	// judged on the whole comparison as waves 0 and 1, then stopped for futility
	shop.records.experiments.round(1, "v1", {
		...begun,
		tries: [{ ...begun.tries[0], at: begun.tries[0]?.at ?? at, endedAt: at }],
		done: [0, 1].map((wave) => ({
			wave,
			comparison: whole?.n ?? 0,
			at,
			round: 1,
		})),
		stopped: { afterWave: 1, why: "futility", at },
	});
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: {
			versions: {
				name: string;
				round?: import("@graph-bench/contracts").RoundView;
			}[];
		}[];
	};
	const round = page.experiments[0]?.versions.find(
		({ name }) => name === "v1",
	)?.round;
	expect(round?.stopped?.afterWave).toBe(1);
	// each conversation by its label, the case labels' (SQ7)
	expect(round?.waves[1]?.conversations[0]?.label).toEqual(expect.any(String));
	const tallies = (round?.waves ?? []).flatMap(({ tally }) =>
		tally ? [tally.words] : [],
	);
	expect(tallies).toHaveLength(2);
	const left = (round?.waves ?? []).filter(
		({ state }) => state === "not replayed",
	);
	expect(left.map(({ wave }) => wave)).toEqual(
		plan.slice(1).map((_, at) => at + 2),
	);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["exp:1"],
		flags: {},
		folder: shop.folder,
	}).text;
	for (const words of tallies) expect(shown).toContain(` · ${words} · `);
	expect(shown).toContain(
		notReplayedWordsOf({
			version: "v1",
			first: left[0]?.wave ?? -1,
			last: left.at(-1)?.wave ?? -1,
			conversations: round?.stopped?.notReplayed.conversations ?? -1,
			replays: round?.stopped?.notReplayed.replays ?? -1,
			judgments: round?.stopped?.notReplayed.judgments ?? -1,
			after: "stop",
		}).show,
	);
	expect(shown).toContain("· decided the stop");
}, 60_000);

test("SQ10 P6 parity: the held-back confirmations left, said alike by show exp:N's head and the page's experiments list (/api/experiments)", async () => {
	const { showExperiment } = await import("../experiment/show-verb");
	const { confirmationsLeftWordsOf } = await import("@graph-bench/contracts");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const { shopWith } = await import("../experiment/shop.fixture");
	const shop = shopWith({});
	await shop.judged(shop.start());
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: { confirmationsLeft?: number }[];
	};
	const left = page.experiments[0]?.confirmationsLeft;
	// the shop's held-back conversations allow one confirmation, none taken yet
	expect(left).toBe(1);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["exp:1"],
		flags: {},
		folder: shop.folder,
	}).text;
	// the page's list says the same words (project-list.tsx's Results, contracts' confirmationsLeftWordsOf)
	expect(shown).toContain(confirmationsLeftWordsOf(left));
}, 60_000);
