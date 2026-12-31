// What the page asks of a run, of a replay by its name, and of a time range's runs.
import { isReplayName } from "@graph-bench/contracts";
import { RunAnswers } from "../runs/reading";
import type { PageAnswers } from "./answers";

export const runRoutes = ({
	records,
	forPage,
	withRun,
	ofRun,
}: PageAnswers) => ({
	"/api/runs": forPage((request) =>
		RunAnswers.runsResponse(records, new URL(request.url)),
	),
	"/api/range/:view": forPage(({ params, url }: Bun.BunRequest<string>) => {
		const asked = new URL(url);
		const replay = asked.searchParams.get("replay");
		if (replay !== null && !isReplayName(replay))
			return new Response(`no replay ${replay}`, { status: 404 });
		return withRun(replay ?? undefined, (records, replay) =>
			RunAnswers.rangeResponse(records, params.view ?? "", asked, replay),
		);
	}),
	"/api/runs/:graphId/:run": ofRun((records, { graphId = "", run = "" }) =>
		RunAnswers.runDetailResponse(records, graphId, run),
	),
	"/api/runs/:graphId/:run/calls": ofRun(RunAnswers.callsResponse),
	"/api/runs/:graphId/:run/calls/:call": ofRun(RunAnswers.callDetailResponse),
	"/api/runs/:graphId/:run/calls/:call/copy": ofRun(RunAnswers.copyResponse),
	"/api/runs/:graphId/:run/client": ofRun(RunAnswers.clientResponse),
	"/api/runs/:graphId/:run/cost": ofRun(RunAnswers.costResponse),
	"/api/runs/:graphId/:run/cache": ofRun(RunAnswers.cacheResponse),
	"/api/runs/:graphId/:run/store": ofRun(RunAnswers.storeResponse),
	"/api/state/:graphId/:run": ofRun(RunAnswers.stateViewResponse),
	"/api/state/:graphId/:run/head": ofRun(RunAnswers.stateHeadResponse),
	"/api/state/:graphId/:run/snapshot": ofRun(RunAnswers.stateSnapshotResponse),
	"/api/state/:graphId/:run/channel/:channel": ofRun(
		RunAnswers.channelLogResponse,
	),
});
