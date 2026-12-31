// The page's read API (see-graph#D25), behind the page session: state, runs, activity and the live feed.
import { join } from "node:path";
import type {
	ExperimentsDropped,
	InstanceState,
	LanggraphConfigState,
	LiveMessage,
	RunDetail,
	RunListing,
	RunSummary,
	StoreView,
} from "@graph-bench/contracts";
import { isRangeView } from "@graph-bench/contracts";
import { CacheReading } from "../cache/reading";
import { CallReading } from "../calls/reading";
import { Capture } from "../capture";
import { Client } from "../client/reading";
import { Cost, daysBeforeOf, spendingOf, spendLogOf } from "../cost";
import { Overview } from "../experiment";
import { Lab } from "../lab";
import { benchHomeOf, isOwnHome } from "../lib/bench-home";
import { homeHubUrlOf } from "../lib/home-hub";
import { invokedText } from "../lib/invoked-text";
import { Project } from "../project";
import { Recording } from "../recording";
import {
	EXPERIMENTS_DROPPED_KEY,
	type Records,
	type RunFacts,
	type RunListingRow,
	type RunRow,
} from "../records";
import { Runs } from "../runs";
import { RunReading } from "../runs/reading";
import { State } from "../state/reading";
import {
	type MenuServersOptions,
	notAttachedOf,
	serversOfAll,
} from "./menu-servers";
import {
	activitySince,
	activityTail,
	commandOutput,
	commandsListed,
} from "./reading";
import { LIVE_CHECK_INTERVAL_MS } from "./reading/consts";
import type { InstanceContext } from "./verb-routes";

export {
	cacheResponse,
	callDetailResponse,
	callsResponse,
	channelLogResponse,
	clientResponse,
	copyResponse,
	costResponse,
	rangeResponse,
	runDetailResponse,
	runsResponse,
	stateHeadResponse,
	stateSnapshotResponse,
	stateViewResponse,
	storeResponse,
} from "../runs/reading/run-answers";

interface BenchFieldsOptions extends MenuServersOptions {
	/** The port the start command names, while nothing is attached. */
	startPort?: number;
}

interface ReadApiOptions extends BenchFieldsOptions {
	instance: InstanceState["instance"];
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

function homeField(): Pick<InstanceState, "home" | "hub"> {
	const home = benchHomeOf();
	const hub = homeHubUrlOf(home);
	return { ...(isOwnHome(home) ? {} : { home }), ...(hub ? { hub } : {}) };
}

/** What the poll says that the instance alone knows: the project, how it is served, its servers. */
export function benchFieldsOf(
	options: BenchFieldsOptions,
): Pick<
	InstanceState,
	"project" | "langgraphConfig" | "servers" | "notAttached"
> {
	const { records } = options;
	const servers = serversOfAll(options);
	return {
		project: { folder: records.project.folder, name: records.project.name },
		langgraphConfig: langgraphConfigOf(records, options.startPort),
		servers,
		notAttached: notAttachedOf(records, servers),
	};
}

/** The poll (recording#D7): the selector's fields of the newest runs, read from stored rows; nothing computed per run. */
export function stateOf(options: ReadApiOptions): InstanceState {
	const { records } = options;
	return {
		...benchFieldsOf(options),
		...homeField(),
		instance: options.instance,
		runs: RunReading.listed(records),
		activity: activityTail(records),
		recording: Recording.switchOf(records),
		...spendingField(records),
		...experimentsField(records),
		...gatheredField(records),
	};
}

/** T56, T151b: the banner's notices of the last day, every poll's: the CLI's line is never taken here. */
function gatheredField(records: Records): Pick<InstanceState, "gathered"> {
	const gathered = records.recentSaidOnce();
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
	return spending
		? {
				spending: {
					...spending,
					log: spendLogOf(records, spending.spent),
					daysBefore: daysBeforeOf(records),
				},
			}
		: {};
}

const found = (value: unknown, missing: string): Response =>
	value === null || value === undefined
		? new Response(missing, { status: 404 })
		: Response.json(value);

/** `GET /api/labs` (call-lab#D4). */
export const labsResponse = (records: Records): Response =>
	Response.json(Lab.list({ records }));

/** `GET /api/labs/:name`: `LabPage`. */
export const labResponse = (records: Records, name: string): Response =>
	found(Lab.page({ records }, name, Runs.withReplay), `no lab ${name}`);

const columnAsked = (of: unknown): "recorded" | "files" | undefined =>
	of === "recorded" || of === "files" ? of : undefined;

/** `GET /api/labs/:name/copy?of=&block=` (call-lab#D6): `ContextCopy`. */
export function labCopyResponse(
	records: Records,
	name: string,
	url: URL,
): Response {
	const of = columnAsked(url.searchParams.get("of"));
	if (!of) return new Response("of is recorded or files", { status: 400 });
	const copy = Lab.columnCopy(
		{ records },
		name,
		of,
		url.searchParams.get("block") ?? "",
	);
	return typeof copy === "string"
		? new Response(copy, { status: 404 })
		: Response.json(copy);
}

/** The most samples one press of the page's Run sends (call-lab#D7). */
const PAGE_RUNS_MOST = 50;

/** `POST /api/labs/:name/run` with `LabRunAsk`: `LabRunAnswer`, 409 with why it cannot go. */
export async function labRunResponse(
	context: InstanceContext,
	name: string,
	request: Request,
): Promise<Response> {
	const asked = (await request.json().catch(() => null)) as {
		of?: unknown;
		n?: unknown;
	} | null;
	const of = columnAsked(asked?.of);
	const n = Number(asked?.n);
	if (!of || !Number.isInteger(n) || n < 1 || n > PAGE_RUNS_MOST)
		return new Response(
			`a run takes of (recorded or files) and n (1 to ${PAGE_RUNS_MOST})`,
			{ status: 400 },
		);
	const ran = Lab.run(context, name, { of, n });
	if (!ran) return new Response(`no lab ${name}`, { status: 404 });
	return Response.json(ran, { status: "stop" in ran ? 409 : 200 });
}

/** `GET /api/activity?since=<seq>`. */
export const activityResponse = (
	{ records }: Pick<InstanceContext, "records">,
	url: URL,
): Response =>
	Response.json(
		activitySince(records, Number(url.searchParams.get("since") ?? 0)),
	);

/** `GET /api/commands`: what the agent typed. */
export const commandsResponse = ({
	records,
}: Pick<InstanceContext, "records">): Response =>
	Response.json(commandsListed(records));

/** `GET /api/commands/:id`: all the agent saw. */
export function commandOutputResponse(
	{ records }: Pick<InstanceContext, "records">,
	id: string,
): Response {
	const output = commandOutput(records, id);
	return output
		? Response.json(output)
		: new Response("its answer is kept no more", { status: 404 });
}

/** `GET /api/live` (SSE): the newest seq, now and on every records change and version start (see-graph#D25, GUI-13). */
export function liveResponse(records: Records, request: Request): Response {
	const encoder = new TextEncoder();
	let timer: ReturnType<typeof setInterval> | undefined;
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
			const markNow = () =>
				`${Overview.markOf(records)} ${records.commands.mark()}`;
			let lastMark = markNow();
			send();
			timer = setInterval(() => {
				const mark = markNow();
				if (mark === lastMark) return;
				lastMark = mark;
				writesSeen++;
				send();
			}, LIVE_CHECK_INTERVAL_MS);
			request.signal.addEventListener("abort", () => {
				clearInterval(timer);
				controller.close();
			});
		},
		cancel() {
			clearInterval(timer);
		},
	});
	return new Response(stream, {
		headers: {
			"content-type": "text/event-stream",
			"cache-control": "no-cache",
		},
	});
}
