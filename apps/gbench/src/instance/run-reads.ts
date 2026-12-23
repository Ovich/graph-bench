// The page's reads of a run, by route: from the records alone, nothing kept in the instance's memory, so they are
// answered the same on the instance's thread and on the page reader's (`page-reader.ts`).
import type { Records } from "../records";
import {
	cacheResponse,
	callDetailResponse,
	callsResponse,
	channelLogResponse,
	clientResponse,
	copyResponse,
	costResponse,
	runDetailResponse,
	runsResponse,
	stateHeadResponse,
	stateSnapshotResponse,
	stateViewResponse,
	storeResponse,
} from "./read-api";

type Params = Record<string, string>;
type RunRead = (records: Records, params: Params, url: URL) => Response;

export const RUN_READS = {
	"/api/runs": (records, _params, url) => runsResponse(records, url),
	"/api/runs/:graphId/:run": (records, params) =>
		runDetailResponse(records, params.graphId ?? "", params.run ?? ""),
	"/api/runs/:graphId/:run/calls": callsResponse,
	"/api/runs/:graphId/:run/client": clientResponse,
	"/api/runs/:graphId/:run/cost": costResponse,
	"/api/runs/:graphId/:run/store": storeResponse,
	"/api/runs/:graphId/:run/cache": cacheResponse,
	"/api/runs/:graphId/:run/calls/:call": callDetailResponse,
	"/api/runs/:graphId/:run/calls/:call/copy": copyResponse,
	"/api/state/:graphId/:run": stateViewResponse,
	"/api/state/:graphId/:run/head": stateHeadResponse,
	"/api/state/:graphId/:run/snapshot": stateSnapshotResponse,
	"/api/state/:graphId/:run/channel/:channel": channelLogResponse,
} satisfies Record<string, RunRead>;

export type RunReadPath = keyof typeof RUN_READS;

/** What the reader's thread is asked, and what it answers. */
export interface ReadAsked {
	id: number;
	path: RunReadPath;
	params: Params;
	url: string;
}
export type ReadAnswered =
	| { ready: true }
	| { id: number; status: number; type: string | null; body: ArrayBuffer }
	| { id: number; error: string };

export const runReadOf = (
	records: Records,
	{ path, params, url }: Omit<ReadAsked, "id">,
): Response => (RUN_READS[path] as RunRead)(records, params, new URL(url));
