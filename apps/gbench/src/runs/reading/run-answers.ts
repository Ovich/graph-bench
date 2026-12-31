// What the page is answered of a run and of a time range's runs, each from what its feature reads.
import { isRangeView, type StoreView } from "@graph-bench/contracts";
import { CacheReading } from "../../cache/reading";
import { CallReading } from "../../calls/reading";
import { Client } from "../../client/reading";
import { CostReading } from "../../cost/reading";
import { LabReading } from "../../lab/reading";
import { ProjectReading } from "../../project/reading";
import type { RecordsReader } from "../../records/reader";
import { State } from "../../state/reading";
import { rangeOf, rangeOfOne } from "./range";
import { runStoreOf } from "./run-store";
import { runDetailOf, runsSummed } from "./run-summary";

/** `GET /api/runs/:graphId/:run/client`: `ClientReading`, each out row with its `match` (one-design#D3, #D14). */
export function clientResponse(
	records: RecordsReader,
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
export function costResponse(
	records: RecordsReader,
	params: CallsParams,
): Response {
	const run = records.runs.get({
		graphId: params.graphId ?? "",
		name: params.run ?? "",
	});
	if (!run)
		return new Response(`no run ${params.graphId}/${params.run}`, {
			status: 404,
		});
	return Response.json(CostReading.ofRun({ records }, run));
}

/** `GET /api/runs/:graphId/:run/store`: the run's `StoreView`, as `show <run> --store` reads it (store-capture §5); a run
 * recorded without the store hook answers an empty view, so the page's read never fails (T65), with why where its graph is
 * Python (V4-1); 404 for no such run. */
export function storeResponse(
	records: RecordsReader,
	params: CallsParams,
): Response {
	const run = records.runs.get({
		graphId: params.graphId ?? "",
		name: params.run ?? "",
	});
	if (!run)
		return new Response(`no run ${params.graphId}/${params.run}`, {
			status: 404,
		});
	const kept = runStoreOf(records, run)?.view;
	if (kept) return Response.json(kept);
	const uncaptured = ProjectReading.storeGapOf(
		records.project.folder,
		run.graphId,
	);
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
	records: RecordsReader,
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
	records: RecordsReader,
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
	records: RecordsReader,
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
	records: RecordsReader,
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
	records: RecordsReader,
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
	return Response.json(
		CacheReading.ofRun({ records }, run, node ? { node } : {}),
	);
}

/** Each model call's cache and cost facts, composed for calls/ (cost-cache §3 *Composition*). */
function factsOf(
	records: RecordsReader,
	run: { graphId: string; name: string },
) {
	const held = records.runs.get(run);
	return held ? CacheReading.facts({ records }, held) : undefined;
}

/** `GET /api/runs?graph=<id>`: a graph's newest runs, each summed (the run's own tools read them). */
export const runsResponse = (records: RecordsReader, url: URL): Response =>
	Response.json(
		runsSummed(records, url.searchParams.get("graph") ?? undefined),
	);

export function runDetailResponse(
	records: RecordsReader,
	graphId: string,
	name: string,
): Response {
	const detail = runDetailOf(records, { graphId, name });
	return detail
		? Response.json(detail)
		: new Response(`no run ${graphId}/${name}`, { status: 404 });
}

/** An ISO moment as the records write one; undefined when not given, null when it is no moment. */
function momentOf(typed: string | null): string | undefined | null {
	if (!typed) return undefined;
	const at = new Date(typed);
	return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** `GET /api/range/<view>`: a time range's runs in one answer (`packages/contracts/range.ts`). */
export async function rangeResponse(
	records: RecordsReader,
	view: string,
	url: URL,
	/** A replay, one of the records' runs (`withReplay`): it alone. */
	replay?: string,
): Promise<Response> {
	const asked = url.searchParams;
	const [one] = replay ? records.runs.headsBetween("", "") : [];
	if (one && isRangeView(view))
		return Response.json(await rangeOfOne(records, view, one));
	const from = momentOf(asked.get("from"));
	const to = momentOf(asked.get("to"));
	if (from === null || to === null)
		return new Response("from and to are ISO moments", { status: 400 });
	const answer = isRangeView(view)
		? await rangeOf(records, view, {
				from,
				to,
				underWay: asked.has("underWay"),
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
export function callsResponse(
	records: RecordsReader,
	params: CallsParams,
): Response {
	const run = { graphId: params.graphId ?? "", name: params.run ?? "" };
	if (!records.runs.get(run))
		return new Response(`no run ${run.graphId}/${run.name}`, { status: 404 });
	const rows = CallReading.rows({ records }, run, factsOf(records, run));
	// call-labs D35 (8): a call with labs carries a `lab` tag, composed here
	return Response.json(
		rows.map((row) =>
			row.n !== undefined &&
			LabReading.ofCall(
				{ records },
				{ graphId: run.graphId, run: run.name, n: row.n },
			).length
				? { ...row, tags: [...row.tags, "lab"] }
				: row,
		),
	);
}

/** `GET /api/runs/:graphId/:run/calls/:call`: model call `0001`… whole (calls#D23). */
export function callDetailResponse(
	records: RecordsReader,
	params: CallsParams,
): Response {
	const run = { graphId: params.graphId ?? "", name: params.run ?? "" };
	const n = /^\d+$/.test(params.call ?? "") ? Number(params.call) : Number.NaN;
	const detail = Number.isNaN(n)
		? null
		: CallReading.detail({ records }, run, n, factsOf(records, run));
	if (!detail)
		return new Response(`no call ${run.graphId}/${run.name}/${params.call}`, {
			status: 404,
		});
	// call-labs#D25: the labs opened from the call, composed here
	const labs = LabReading.ofCall(
		{ records },
		{ graphId: run.graphId, run: run.name, n },
	);
	return Response.json(labs.length ? { ...detail, labs } : detail);
}

/** `GET /api/runs/:graphId/:run/calls/:call/copy?block=` (call-labs#D23): `ContextCopy`. */
export function copyResponse(
	records: RecordsReader,
	params: CallsParams,
	url: URL,
): Response {
	const copy = LabReading.copy(
		{ records },
		`${params.graphId ?? ""}/${params.run ?? ""}/${params.call ?? ""}`,
		url.searchParams.get("block") ?? "",
	);
	return typeof copy === "string"
		? new Response(copy, { status: 404 })
		: Response.json(copy);
}
