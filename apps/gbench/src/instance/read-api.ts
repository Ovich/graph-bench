// The page's read API (see-graph#D25), behind the page session: state, runs, activity and the live feed.
import { join } from "node:path";
import type {
	ActivityRow,
	ExperimentsDropped,
	InstanceState,
	LanggraphConfigState,
	LiveMessage,
	RunCode,
	RunDetail,
	RunListing,
	RunSummary,
	StoreView,
} from "@graph-bench/contracts";
import { isRangeView } from "@graph-bench/contracts";
import { Cache } from "../cache";
import { Calls } from "../calls";
import { Capture } from "../capture";
import { Client } from "../client";
import { Cost, spendingOf } from "../cost";
import type { AttachedGraphs } from "../discovery";
import { Overview } from "../experiment";
import { Lab } from "../lab";
import { benchHomeOf, isOwnHome } from "../lib/bench-home";
import { codeWords } from "../lib/code-words";
import { homeHubUrlOf } from "../lib/home-hub";
import { invokedText } from "../lib/invoked-text";
import { Project } from "../project";
import { Recording } from "../recording";
import {
	EXPERIMENTS_DROPPED_KEY,
	Records,
	type RunFacts,
	type RunListingRow,
	type RunRow,
} from "../records";
import { nestedInOf, Runs } from "../runs";
import { State } from "../state";
import {
	ACTIVITY_PAGE_MAX,
	ACTIVITY_TAIL_SIZE,
	LIVE_CHECK_INTERVAL_MS,
	NEWEST_RUNS_SIZE,
} from "./consts";
import { notAttachedOf, serversOfAll } from "./menu-servers";
import { runCallsSummaryOf, runCostSummaryOf } from "./run-calls-summaries";
import type { InstanceContext } from "./verb-routes";

interface ReadApiOptions {
	records: Records;
	/** The instance's attached servers: the assistants each graph is served by. */
	discovery?: Pick<AttachedGraphs, "assistantOf">;
	/** The same per checkout in use, where several are served. */
	attached?: {
		records: Records;
		discovery: Pick<AttachedGraphs, "assistantOf">;
	}[];
	/** The switch over the checkouts in use; these records' own when not given. */
	recording?: InstanceState["recording"];
	/** The port the start command names, while nothing is attached. */
	startPort?: number;
	instance: InstanceState["instance"];
}

const isSettled = (run: RunRow): boolean =>
	run.status !== "pending" && run.status !== "running";

/** Where the run's code was, only when the project's runs come from several checkouts. */
function codeField(
	records: Records,
	run: { branch?: string; commit: string; worktree: string },
): { code?: RunCode } {
	const at = records.checkouts.haveRunsOfSeveral() ? codeWords(run) : "";
	return at ? { code: { at, checkout: run.worktree } } : {};
}

/** The run's summary without its price: what the poll reads, a still-running run's price being left to its own answer. */
function runSummaryOf(records: Records, run: RunFacts): RunSummary {
	return {
		...codeField(records, run),
		...nestedField(records, run.runId),
		graphId: run.graphId,
		name: run.name,
		address: `gbench://${records.project.name}/${run.graphId}/${run.name}`,
		threadId: run.threadId,
		runId: run.runId,
		status: run.status,
		threadStatus: run.threadStatus,
		...(run.interrupt ? { interrupt: run.interrupt } : {}),
		startedBy: run.startedBy,
		byBench: run.byBench,
		startedAt: run.startedAt,
		endedAt: run.endedAt,
		callsFrom: Calls.from(run),
		...(run.recording === undefined ? {} : { recording: run.recording }),
		...(run.startedAtNode ? { startedAtNode: run.startedAtNode } : {}),
		...(run.caseName ? { case: run.caseName } : {}),
		...runCallsSummaryOf(records, run),
		// field-019#D19 (b): a settled run's price is kept; a running run's is read on its own answer only
		...(isSettled(run) ? runCostSummaryOf(records, run) : {}),
	};
}

/** `GET /api/runs/:graphId/:run/client`: `ClientReading`, each out row with its `match` (one-design#D3, #D14). */
export function clientResponse(
	records: Records,
	params: CallsParams,
): Response {
	const reading = Client.read(
		{ records },
		{ graphId: params.graphId ?? "", name: params.run ?? "" },
	);
	return reading
		? Response.json(reading)
		: new Response(`no run ${params.graphId}/${params.run}`, { status: 404 });
}

/** `GET /api/runs/:graphId/:run/cost`: `RunCost` (cost-cache#D19). */
export function costResponse(records: Records, params: CallsParams): Response {
	const run = records.runs.get({
		graphId: params.graphId ?? "",
		name: params.run ?? "",
	});
	if (!run)
		return new Response(`no run ${params.graphId}/${params.run}`, {
			status: 404,
		});
	return Response.json(Cost.ofRun({ records }, run));
}

/** `GET /api/runs/:graphId/:run/store`: the run's `StoreView`, as `show <run> --store` reads it (store-capture §5); a run
 * recorded without the store hook answers an empty view, so the page's read never fails (T65), with why where its graph is
 * Python (V4-1); 404 for no such run. */
export function storeResponse(records: Records, params: CallsParams): Response {
	const run = records.runs.get({
		graphId: params.graphId ?? "",
		name: params.run ?? "",
	});
	if (!run)
		return new Response(`no run ${params.graphId}/${params.run}`, {
			status: 404,
		});
	const kept = Runs.storeOf(records, run)?.view;
	if (kept) return Response.json(kept);
	const uncaptured = Project.storeGapOf(records.project.folder, run.graphId);
	return Response.json(
		uncaptured ? { ...noStoreCalls, uncaptured } : noStoreCalls,
	);
}

const noStoreCalls: StoreView = {
	seed: [],
	seedNamespaces: [],
	changes: [],
	misses: [],
	ops: [],
};

/** `GET /api/state/:graphId/:run`: `RunStateView`, the State tool's (graph-bench-state#D11, US10). */
export function stateViewResponse(
	records: Records,
	params: CallsParams,
): Response {
	const view = State.view(
		{ records },
		{ graphId: params.graphId ?? "", name: params.run ?? "" },
	);
	return view
		? Response.json(view)
		: new Response(`no run ${params.graphId}/${params.run}`, { status: 404 });
}

/** `GET /api/state/:graphId/:run/head`: `RunStateHead`, the run header's and picker's: read whatever tool is shown. */
export function stateHeadResponse(
	records: Records,
	params: CallsParams,
): Response {
	const head = State.head(
		{ records },
		{ graphId: params.graphId ?? "", name: params.run ?? "" },
	);
	return head
		? Response.json(head)
		: new Response(`no run ${params.graphId}/${params.run}`, { status: 404 });
}

/** `GET /api/state/:graphId/:run/snapshot?checkpoint=`: `StateSnapshot`, the run's last root checkpoint by default (graph-bench-large-state US4). */
export function stateSnapshotResponse(
	records: Records,
	params: CallsParams,
	url: URL,
): Response {
	const snapshot = State.snapshot(
		{ records },
		{ graphId: params.graphId ?? "", name: params.run ?? "" },
		url.searchParams.get("checkpoint") ?? undefined,
	);
	return snapshot
		? Response.json(snapshot)
		: new Response(`no checkpoint of ${params.graphId}/${params.run}`, {
				status: 404,
			});
}

/** `GET /api/state/:graphId/:run/channel/:channel`: `ChannelWrite[]` over the run's thread (graph-bench-large-state US3). */
export function channelLogResponse(
	records: Records,
	params: CallsParams & { channel?: string },
): Response {
	const run = records.runs.get({
		graphId: params.graphId ?? "",
		name: params.run ?? "",
	});
	if (!run)
		return new Response(`no run ${params.graphId}/${params.run}`, {
			status: 404,
		});
	return Response.json(
		State.channelLog(
			{ records },
			{ graphId: run.graphId, threadId: run.threadId },
			params.channel ?? "",
		),
	);
}

/** `GET /api/runs/:graphId/:run/cache?node=`: `CacheRun` (cost-cache#D19). */
export function cacheResponse(
	records: Records,
	params: CallsParams,
	url: URL,
): Response {
	const run = records.runs.get({
		graphId: params.graphId ?? "",
		name: params.run ?? "",
	});
	if (!run)
		return new Response(`no run ${params.graphId}/${params.run}`, {
			status: 404,
		});
	const node = url.searchParams.get("node") || undefined;
	return Response.json(Cache.ofRun({ records }, run, node ? { node } : {}));
}

/** Each model call's cache and cost facts, composed for calls/ (cost-cache §3 *Composition*). */
function factsOf(records: Records, run: { graphId: string; name: string }) {
	const held = records.runs.get(run);
	return held ? Cache.facts({ records }, held) : undefined;
}

const graphIdsOf = (records: Records): string[] =>
	records.graphs.list().map((graph) => graph.graphId);

/** graph-bench-connect#D15: read each time, so an edited `langgraph.json` shows at once. */
function langgraphConfigOf(
	records: Records,
	port?: number,
): LanggraphConfigState | null {
	const { folder } = records.project;
	const [first] = Project.several(folder);
	const config =
		Project.find(folder, { served: graphIdsOf(records) }) ??
		// several and none attached: the first says how one is served, never that this is an app
		(first === undefined ? null : Project.find(join(folder, first)));
	return config
		? {
				configFile: config.configFile,
				language: config.language,
				graphs: config.graphs.map((graph) => graph.id),
				// T125, V3-18: the brief's serve line, record form where the store capture works, as gbench was invoked
				startCommand: invokedText(
					Capture.servedRecordedLine(
						config.language,
						Project.startCommand(config, folder, port),
					),
				),
			}
		: null;
}

/** The selector's row (recording#D7): stored fields only. */
const listingOf =
	(records: Records) =>
	(row: RunListingRow): RunListing => ({
		...codeField(records, row),
		graphId: row.graphId,
		name: row.name,
		threadId: row.threadId,
		status: row.status,
		...(row.threadStatus ? { threadStatus: row.threadStatus } : {}),
		...(row.interrupt ? { interrupt: row.interrupt } : {}),
		startedAt: row.startedAt,
		...(row.endedAt ? { endedAt: row.endedAt } : {}),
		...(row.recording === undefined ? {} : { recording: row.recording }),
		byBench: row.byBench,
		startedBy: row.startedBy,
		calls: row.calls,
		...(row.startedAtNode ? { startedAtNode: row.startedAtNode } : {}),
		...nestedField(records, row.runId),
	});

/** T127 (V2-6): where an app or seeded run is nested, the one origin the CLI's show says; none for any other run. */
function nestedField(
	records: Records,
	runId: string,
): Pick<RunListing, "nestedIn"> {
	const nestedIn = nestedInOf(records, runId);
	return nestedIn ? { nestedIn } : {};
}

function homeField(): Pick<InstanceState, "home" | "hub"> {
	const home = benchHomeOf();
	const hub = homeHubUrlOf(home);
	return { ...(isOwnHome(home) ? {} : { home }), ...(hub ? { hub } : {}) };
}

/** The poll (recording#D7): the selector's fields of the newest runs, read from stored rows; nothing computed per run. */
export function stateOf(options: ReadApiOptions): InstanceState {
	const { records } = options;
	// T151b: a poll takes no line said once from the CLI; it shows each in the Activity, for good
	records.activity.addSaidOnce();
	const servers = serversOfAll(options);
	return {
		project: { folder: records.project.folder, name: records.project.name },
		...homeField(),
		langgraphConfig: langgraphConfigOf(records, options.startPort),
		servers,
		notAttached: notAttachedOf(records, servers),
		instance: options.instance,
		runs: records.runs
			.listings({ limit: NEWEST_RUNS_SIZE })
			.map(listingOf(records)),
		activity: records.activity
			.tail(ACTIVITY_TAIL_SIZE)
			.map((row) => placedRow({ records }, row)),
		recording: options.recording ?? Recording.switchOf(records),
		...spendingField(records),
		...experimentsField(records),
		...gatheredField(records),
	};
}

/** T56, T151b: the banner's notices of the last day, every poll's: the CLI's line is never taken here. */
function gatheredField(records: Records): Pick<InstanceState, "gathered"> {
	const gathered = Records.recentSaidOnce(records.project.recordsFolder);
	return gathered.length ? { gathered } : {};
}

/** The rail's count of experiments, the list's lines; absent while there is none. */
function experimentsField(
	records: Records,
): Pick<InstanceState, "experiments"> {
	const count = Overview.lineCount(records);
	const dropped = droppedOf(records.meta.get(EXPERIMENTS_DROPPED_KEY));
	return count || dropped
		? { experiments: { count, ...(dropped ? { dropped } : {}) } }
		: {};
}

/** The last drop of older experiments, as the upgrade kept it; none when it did not, or it does not read. */
function droppedOf(kept: string | undefined): ExperimentsDropped | undefined {
	if (!kept) return undefined;
	try {
		return JSON.parse(kept) as ExperimentsDropped;
	} catch {
		return undefined;
	}
}

/** The cap's spend (node-replay#D17): sums in the database, an ended run's dollars read once. */
function spendingField(records: Records): Pick<InstanceState, "spending"> {
	const spending = spendingOf(records);
	return spending ? { spending } : {};
}

/** Most runs one recording lists in the selector. */
const RECORDING_RUNS_MOST = 500;

/**
 * `GET /api/runs?graph=<id>`: a graph's newest runs, each summed (the run's own tools read them);
 * `GET /api/runs?recording=<id>`: one recording's runs as the selector lists them, stored fields only (recording#D7).
 */
export function runsResponse(records: Records, url: URL): Response {
	const graphId = url.searchParams.get("graph") ?? undefined;
	const recording = url.searchParams.get("recording");
	if (recording !== null)
		return Response.json(
			records.runs
				.listings({
					recording: Number(recording),
					...(graphId ? { graphId } : {}),
					limit: RECORDING_RUNS_MOST,
				})
				.map(listingOf(records)),
		);
	return Response.json(
		records.runs
			.heads({ graphId, limit: NEWEST_RUNS_SIZE })
			.map((run) => runSummaryOf(records, run)),
	);
}

/** `GET /api/recordings` (recording#D2): every recording, newest first; read when the selector opens. */
export function recordingsResponse(records: Records): Response {
	return Response.json(Recording.summaries(records));
}

export function runDetailResponse(
	records: Records,
	graphId: string,
	name: string,
): Response {
	const run = records.runs.get({ graphId, name });
	if (!run) return new Response(`no run ${graphId}/${name}`, { status: 404 });
	const summary = runSummaryOf(records, run);
	// L-6: the detail names the parent's call made in the run, which the run's header leads back to
	const call = summary.nestedIn && Runs.parentCallOf(records, run.runId);
	const detail: RunDetail = {
		...summary,
		...(summary.nestedIn && call
			? { nestedIn: { ...summary.nestedIn, call } }
			: {}),
		...runCostSummaryOf(records, run),
		tasks: records.tasks.list(run),
		checkpoints: records.checkpoints.list(run),
		interrupt: run.interrupt,
		error:
			run.status === "error"
				? (Calls.apiError(records, run) ?? run.error)
				: run.error,
		values: run.values,
		worktree: run.worktree,
		commit: run.commit,
	};
	return Response.json(detail);
}

/** An ISO moment as the records write one; undefined when not given, null when it is no moment. */
function momentOf(typed: string | null): string | undefined | null {
	if (!typed) return undefined;
	const at = new Date(typed);
	return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** `GET /api/range/<view>`: a time range's runs in one answer (`packages/contracts/range.ts`). */
export async function rangeResponse(
	records: Records,
	view: string,
	url: URL,
): Promise<Response> {
	const asked = url.searchParams;
	const from = momentOf(asked.get("from"));
	const to = momentOf(asked.get("to"));
	if (from === null || to === null)
		return new Response("from and to are ISO moments", { status: 400 });
	const answer = isRangeView(view)
		? await Runs.range(records, view, {
				from,
				to,
				graph: asked.getAll("graph"),
				thread: asked.get("thread") ?? undefined,
				before: asked.get("before") ?? undefined,
				changed: asked.get("changed") ?? undefined,
			})
		: undefined;
	return answer
		? Response.json(answer)
		: new Response(`no view ${view} of a range`, { status: 404 });
}

type CallsParams = { graphId?: string; run?: string; call?: string };

/** `GET /api/runs/:graphId/:run/calls`: the run's calls in run order (calls#D23). */
export function callsResponse(records: Records, params: CallsParams): Response {
	const run = { graphId: params.graphId ?? "", name: params.run ?? "" };
	if (!records.runs.get(run))
		return new Response(`no run ${run.graphId}/${run.name}`, { status: 404 });
	const rows = Calls.rows({ records }, run, factsOf(records, run));
	// call-labs D35 (8): a call with labs carries a `lab` tag, composed here
	return Response.json(
		rows.map((row) =>
			row.n !== undefined &&
			Lab.ofCall({ records }, { graphId: run.graphId, run: run.name, n: row.n })
				.length
				? { ...row, tags: [...row.tags, "lab"] }
				: row,
		),
	);
}

/** `GET /api/runs/:graphId/:run/calls/:call`: model call `0001`… whole (calls#D23). */
export function callDetailResponse(
	records: Records,
	params: CallsParams,
): Response {
	const run = { graphId: params.graphId ?? "", name: params.run ?? "" };
	const n = /^\d+$/.test(params.call ?? "") ? Number(params.call) : Number.NaN;
	const detail = Number.isNaN(n)
		? null
		: Calls.detail({ records }, run, n, factsOf(records, run));
	if (!detail)
		return new Response(`no call ${run.graphId}/${run.name}/${params.call}`, {
			status: 404,
		});
	// call-labs#D25: the labs opened from the call, composed here
	const labs = Lab.ofCall(
		{ records },
		{ graphId: run.graphId, run: run.name, n },
	);
	return Response.json(labs.length ? { ...detail, labs } : detail);
}

const found = (value: unknown, missing: string): Response =>
	value === null || value === undefined
		? new Response(missing, { status: 404 })
		: Response.json(value);

/** `GET /api/labs` (call-labs#D25). */
export const labsResponse = (records: Records): Response =>
	Response.json(Lab.list({ records }));

/** `GET /api/labs/:name`. */
export const labResponse = (records: Records, name: string): Response =>
	found(Lab.detail({ records }, name), `no lab ${name}`);

const roundOf = (url: URL): number | undefined => {
	const round = Number(url.searchParams.get("round"));
	return Number.isInteger(round) && round > 0 ? round : undefined;
};

/** `GET /api/labs/:name/variants/:variant/context[?round=<r>][&against=<variant>]`: an ask's round gets the ask's own body as sent. */
export const variantContextResponse = (
	records: Records,
	name: string,
	variant: string,
	url: URL,
): Response =>
	found(
		Lab.context(
			{ records },
			name,
			variant,
			roundOf(url),
			url.searchParams.get("against") ?? undefined,
		),
		`no variant v:${variant} in lab ${name}`,
	);

/** `GET /api/runs/:graphId/:run/calls/:call/copy?block=` (call-labs#D23): `ContextCopy`. */
export function copyResponse(
	records: Records,
	params: CallsParams,
	url: URL,
): Response {
	const copy = Lab.copy(
		{ records },
		`${params.graphId ?? ""}/${params.run ?? ""}/${params.call ?? ""}`,
		url.searchParams.get("block") ?? "",
	);
	return typeof copy === "string"
		? new Response(copy, { status: 404 })
		: Response.json(copy);
}

export function activityResponse(context: InstanceContext, url: URL): Response {
	const since = Number(url.searchParams.get("since") ?? 0);
	return Response.json(
		context.records.activity
			.since(Number.isFinite(since) ? since : 0, ACTIVITY_PAGE_MAX)
			.map((row) => placedRow(context, row)),
	);
}

/** Where a row leads: a read of a variant was filed with its address as a graph; it leads to its lab. */
export function placedRow(
	{ records }: Pick<InstanceContext, "records">,
	row: ActivityRow,
): ActivityRow {
	const { graphId = "", run: _, ...rest } = row;
	const lab = /^v:/.test(graphId)
		? records.variants.get(graphId.slice(2))?.lab
		: undefined;
	return lab ? { ...rest, lab } : row;
}

/** `GET /api/live` (SSE): the newest seq, now and on every records change and version start (see-graph#D25, GUI-13). */
export function liveResponse(
	records: Records,
	request: Request,
	/** Called once when the page's feed closes: the page is gone (graph-bench-connect#D8). */
	onClosed: () => void = () => undefined,
): Response {
	const encoder = new TextEncoder();
	let timer: ReturnType<typeof setInterval> | undefined;
	let closed = false;
	const closeOnce = () => {
		clearInterval(timer);
		if (closed) return;
		closed = true;
		onClosed();
	};
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			// calls#D23 (T6): the seq moves on every records write, a call row's included, which adds no Activity row; the
			// page reads it as "something changed", never as an Activity seq (it reads Activity from its own last row)
			let writesSeen = 0;
			const send = () => {
				const message: LiveMessage = { seq: records.seq() + writesSeen };
				controller.enqueue(
					encoder.encode(`data: ${JSON.stringify(message)}\n\n`),
				);
			};
			// a line on an experiment that starts or ends may write no record, and what is under way shows: both move the feed
			let lastMark = Overview.markOf(records);
			send();
			timer = setInterval(() => {
				const mark = Overview.markOf(records);
				if (mark === lastMark) return;
				lastMark = mark;
				writesSeen++;
				send();
			}, LIVE_CHECK_INTERVAL_MS);
			request.signal.addEventListener("abort", () => {
				closeOnce();
				controller.close();
			});
		},
		cancel() {
			closeOnce();
		},
	});
	return new Response(stream, {
		headers: {
			"content-type": "text/event-stream",
			"cache-control": "no-cache",
		},
	});
}
