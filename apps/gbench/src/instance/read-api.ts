// The page's read API (see-graph#D25), behind the page session: state, runs, activity and the live feed.
import type {
	ActivityRow,
	AgentServerState,
	CalibrationAct,
	CalibrationLabelAct,
	InstanceState,
	LanggraphConfigState,
	LiveMessage,
	RunDetail,
	RunListing,
	RunSummary,
} from "@graph-bench/contracts";
import { APP_RUNS_URL } from "@graph-bench/contracts";
import { Cache } from "../cache";
import { Calls } from "../calls";
import { Capture, captureFieldsOf } from "../capture";
import { Client } from "../client";
import { Compare } from "../compare";
import { Cost } from "../cost";
import type { AttachedGraphs } from "../discovery";
import { Experiment, type ExperimentContext } from "../experiment";
import { Lab } from "../lab";
import { Project } from "../project";
import { Recording } from "../recording";
import type { Records, RunListingRow, RunRow } from "../records";
import { State } from "../state";
import {
	ACTIVITY_PAGE_MAX,
	ACTIVITY_TAIL_SIZE,
	LIVE_CHECK_INTERVAL_MS,
	NEWEST_RUNS_SIZE,
} from "./consts";
import { runCallsSummaryOf, runCostSummaryOf } from "./run-calls-summaries";
import type { InstanceContext } from "./verb-routes";

interface ReadApiOptions {
	records: Records;
	/** The instance's attached servers: the assistants each graph is served by. */
	discovery: Pick<AttachedGraphs, "assistantOf">;
	instance: InstanceState["instance"];
}

const isSettled = (run: RunRow): boolean =>
	run.status !== "pending" && run.status !== "running";

/** The run's summary without its price: what the poll reads, a still-running run's price being left to its own answer. */
function runSummaryOf(records: Records, run: RunRow): RunSummary {
	return {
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

/** The hook's state in one server, as `doctor` reads it (capture-hook#D29): off when the folder has no langgraph.json. */
function captureFieldsOfServer(
	records: Records,
	discovery: Pick<AttachedGraphs, "assistantOf">,
	graphIds: string[],
) {
	return captureFieldsOf(
		Capture.stateOfGraphs(
			records,
			(graphId) => discovery.assistantOf(graphId),
			graphIds,
		),
	);
}

function serversOf(
	records: Records,
	discovery: Pick<AttachedGraphs, "assistantOf">,
): AgentServerState[] {
	const graphs = records.graphs.list();
	const servers = new Map<string, AgentServerState>(
		records.servers
			.list()
			// app-project#1261: the app's graphs carry their own entry; a server row a watch once wrote for it is stale
			.filter((server) => server.url !== APP_RUNS_URL)
			.map((server) => [
				server.url,
				{
					url: server.url,
					language: server.language,
					up: server.state === "up",
					state: server.state,
					...(server.attachedAt ? { attachedAt: server.attachedAt } : {}),
					...(server.attachedBy ? { attachedBy: server.attachedBy } : {}),
					graphs: [],
				},
			]),
	);
	for (const graph of graphs) {
		const server: AgentServerState = servers.get(graph.url) ?? {
			url: graph.url,
			language: graph.language,
			up: graph.state === "up",
			state: graph.state === "gone" ? undefined : graph.state,
			graphs: [],
		};
		server.graphs.push({
			graph_id: graph.graphId,
			assistant_id: graph.graphId,
			name: graph.graphId,
			state: graph.state,
			since: graph.since,
			markSources: records.activity.markSeqsOf(graph.graphId),
			runCount: records.runs.countOf(graph.graphId),
		});
		servers.set(graph.url, server);
	}
	return [...servers.values()].map((server) => ({
		...server,
		...captureFieldsOfServer(
			records,
			discovery,
			server.graphs.map((graph) => graph.graph_id),
		),
	}));
}

/** graph-bench-connect#D15: read each time, so an edited `langgraph.json` shows at once. */
function langgraphConfigOf(folder: string): LanggraphConfigState | null {
	const config = Project.find(folder);
	return config
		? {
				configFile: config.configFile,
				language: config.language,
				graphs: config.graphs.map((graph) => graph.id),
				startCommand: Project.startCommand(config, folder),
			}
		: null;
}

/** The selector's row (recording#D7): stored fields only. */
const listingOf = (row: RunListingRow): RunListing => ({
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
});

/** The poll (recording#D7): the selector's fields of the newest runs, read from stored rows; nothing computed per run. */
export function stateOf(options: ReadApiOptions): InstanceState {
	const { records } = options;
	return {
		project: { folder: records.project.folder, name: records.project.name },
		langgraphConfig: langgraphConfigOf(records.project.folder),
		servers: serversOf(records, options.discovery),
		instance: options.instance,
		runs: records.runs.listings({ limit: NEWEST_RUNS_SIZE }).map(listingOf),
		activity: records.activity
			.tail(ACTIVITY_TAIL_SIZE)
			.map((row) => placedRow({ records }, row)),
		recording: Recording.switchOf(records),
	};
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
				.map(listingOf),
		);
	return Response.json(
		records.runs
			.listWithoutValues({ graphId, limit: NEWEST_RUNS_SIZE })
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
	const detail: RunDetail = {
		...runSummaryOf(records, run),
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

/** `GET /api/experiments` (experiments#D34). */
export const experimentsResponse = (context: ExperimentContext): Response =>
	Response.json(Experiment.list(context));

/** `GET /api/experiments/:id`, `exp:<n>` or `<n>` (experiments#D34). */
export const experimentResponse = (
	context: ExperimentContext,
	id: string,
): Response => found(Experiment.detail(context, id), `no experiment ${id}`);

/** `GET /api/experiments/:id/comparisons`: its versions, comparisons and decisions. */
export const comparisonsResponse = (
	context: ExperimentContext,
	id: string,
): Response => {
	const held = context.records.experiments.get(Number(id.replace("exp:", "")));
	return found(
		held && Compare.hidden(context, Compare.in(context, held)),
		`no experiment ${id}`,
	);
};

/** `GET /api/comparisons/:n`: one comparison, with its pairs once it is finished. */
export const comparisonResponse = (
	context: ExperimentContext,
	n: string,
): Response =>
	found(
		Compare.hidden(context, Compare.detail(context, Number(n))),
		`no compare:${n}`,
	);

/** `GET /api/comparisons/:n/calibration`: the pairs the human calibrates on now, nothing in them naming a side. */
export const calibrationResponse = (
	context: ExperimentContext,
	n: string,
): Response =>
	found(
		Compare.judging(context, Number(n)),
		`no correction of the judges on compare:${n} now`,
	);

/** `POST /api/comparisons/:n/calibration`: one act of theirs, kept at once. */
export async function calibratedResponse(
	context: ExperimentContext,
	n: string,
	request: Request,
): Promise<Response> {
	const act = (await request.json().catch(() => ({}))) as CalibrationAct;
	const answer = Compare.judge(context, Number(n), act);
	return Response.json(answer, { status: "refused" in answer ? 409 : 200 });
}

/** `GET /api/experiments/:id/calibration`: the person's calibration of its rubric in force. */
export const experimentCalibrationResponse = (
	context: ExperimentContext,
	id: string,
): Response =>
	found(
		Compare.calibration(context, id),
		`no experiment ${id} with a judged rubric`,
	);

/** `POST /api/experiments/:id/calibration`: one label, kept at once; 409 when it cannot be. */
export async function experimentCalibrationLabelledResponse(
	context: ExperimentContext,
	id: string,
	request: Request,
): Promise<Response> {
	const act = (await request.json().catch(() => ({}))) as CalibrationLabelAct;
	const answer = Compare.label(context, id, act);
	return Response.json(answer, { status: "refused" in answer ? 409 : 200 });
}

/** `GET /api/experiments/:id/found?words=`: the variants with a reply that holds the words. */
export const experimentFoundResponse = (
	context: ExperimentContext,
	id: string,
	url: URL,
): Response =>
	found(
		Experiment.found(context, id, url.searchParams.get("words") ?? ""),
		`no experiment ${id}`,
	);

/** `POST /api/experiment/pause` and `/continue` (experiments#D5, #D23): the page's only write, the flag, its event and Activity row. */
export function pauseResponse(
	context: ExperimentContext,
	pressed: "pause" | "continue",
): Response {
	const id = Experiment.openId(context);
	if (!id) return new Response("no open experiment", { status: 409 });
	if (pressed === "pause") Experiment.pause(context);
	else Experiment.continue(context, "page");
	context.records.activity.add({
		kind: "event",
		act: true,
		text: `${pressed === "pause" ? "paused" : "continued"} ${id} on the page`,
		experiment: {
			id,
			act: pressed,
			needsHuman: Experiment.needsHuman(context),
		},
	});
	return Response.json({ paused: pressed === "pause" });
}

export function activityResponse(
	context: ExperimentContext,
	url: URL,
): Response {
	const since = Number(url.searchParams.get("since") ?? 0);
	return Response.json(
		context.records.activity
			.since(Number.isFinite(since) ? since : 0, ACTIVITY_PAGE_MAX)
			.map((row) => Compare.hiddenRow(context, placedRow(context, row))),
	);
}

/**
 * Where a row leads. A read of an experiment, a comparison or a variant was filed with its address as a graph, rows of
 * before too: it leads to its experiment, or to its lab. A lab's act leads to the experiment open now.
 */
export function placedRow(
	{ records }: Pick<ExperimentContext, "records">,
	row: ActivityRow,
): ActivityRow {
	const { graphId = "", run: _, ...rest } = row;
	const open = records.experiments.current();
	const n = Number(/^compare:(\d+)$/.exec(graphId)?.[1]);
	const experiment =
		graphId === "@exp"
			? open?.id
			: Number(/^exp:(\d+)$/.exec(graphId)?.[1]) ||
				records.comparisons.get(n)?.experiment;
	const lab = /^v:/.test(graphId)
		? records.variants.get(graphId.slice(2))?.lab
		: undefined;
	if (experiment) return { ...rest, openExperiment: `exp:${experiment}` };
	if (lab) return { ...rest, lab };
	return open && row.lab !== undefined && !row.experiment
		? { ...row, openExperiment: `exp:${open.id}` }
		: row;
}

/** `GET /api/live` (SSE): the newest seq, now and on every records change (see-graph#D25). */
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
			let lastMark = records.changeMark();
			send();
			timer = setInterval(() => {
				const mark = records.changeMark();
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
