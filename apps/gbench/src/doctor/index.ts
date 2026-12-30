// `gbench doctor` (plan D24, D40, D32): one line per server the records know, checked live by doctor itself, the
// instance's own state beside it when they differ, the auth line, and the instance. Starts nothing.
import { isAppServer, type LabSendsWord } from "@graph-bench/contracts";
import type { Graph, ServerInfo } from "@graph-bench/langgraph";
import {
	appsOutlivingTheirRecord,
	Capture,
	type CaptureState,
	type CaptureWriter,
	capturesTheStore,
	type OutlivedApp,
	outlivedAppLine,
	type RedactionResult,
	serverCaptureText,
} from "../capture";
import { Cost } from "../cost";
import {
	AUTH_ENV,
	alsoServesLine,
	DEFAULT_SERVERS,
	discoveryOff,
	notAgentServerNext,
	recordServedServers,
	runningServers,
	sharedFolderLines,
	startPort,
	unreachableWords,
} from "../discovery";
import { Instance, type InstanceStanding } from "../instance";
import { gbenchLine } from "../lib/command-lines";
import { START_SERVER_HINT } from "../lib/langgraph-dev-command";
import { serverKeyMissingWords } from "../lib/missing-setting";
import { listenersUnreadLine } from "../lib/process-table";
import { keyFileOf, labSendsOf, sendEnvOf, sendsLineOf } from "../lib/send-key";
import { GBENCH_VERSION } from "../lib/version";
import { type LangGraphJson, Project } from "../project";
import { Recording } from "../recording";
import { type GraphRow, Records, type ServerRow } from "../records";
import { Versions } from "../versions";
import { CALLS_CAPTURED_LINE, CALLS_NOT_SEEN_LINE } from "./consts";
import { newerVersionLine, newerVersionOf } from "./newer-version";
import {
	addressOf,
	findingFor,
	type MovedServer,
	movedOf,
	type ServerFinding,
	stateOf,
} from "./server-findings";
import {
	instanceLines,
	serverHookLines,
	storeCaptureOf,
} from "./standing-lines";

export { MalformedServerAddress } from "@graph-bench/langgraph";
export { movedOf, type ServerFinding } from "./server-findings";

interface DoctorServer {
	finding: ServerFinding;
	/** The running instance's own state of this server when it differs from doctor's (only it can say reloading). */
	instanceSays?: string;
	/** Graphs this server serves whose `graph_id` is attached from another URL (D1). */
	alsoServes: Array<{ graphId: string; attachedFrom: string }>;
	/** Graphs attached from this server that it no longer serves, kept with their history (D12). */
	gone: string[];
	/** capture-hook#D12, D29: what the capture hooks report for this server, when it is up. */
	capture?: CaptureState;
	/** The hook its process loaded (`Capture.hooksOfServers`), said beside its capture as bare `gbench` says it (V3-4). */
	loadedHook?: string | null;
	/** The recorded URL is silent and another loopback host answers it (field-019#D15, US9). */
	moved?: MovedServer;
	/** Every graph the records attach from this server is gone: nothing to move or attach, only to detach (field-019#D20). */
	goneOnly?: boolean;
	/** T29: served with reload on, its process tree says; an agent's server runs with `--no-reload`. */
	reloads?: true;
	/** How and when the bench first attached this server, as its record says (field-019#D7); absent before 0.1.9. */
	attachedAt?: string;
	attachedBy?: "argument" | "probe" | "attach";
	/** C3 #10: each graph attached from it whose newest run failed on a key its server lacks, said. */
	keyless?: string[];
}

/** A graph's newest run that failed, with the server it is attached from. */
interface NewestFailure {
	graphId: string;
	url: string;
	error: string;
}

/** C3 #10: the server's graphs whose newest run failed for want of a key, one line each. */
export function keylessLinesOf(
	failures: readonly NewestFailure[],
	url: string,
): string[] {
	return failures.flatMap((failure) => {
		const words =
			failure.url === url ? serverKeyMissingWords(failure.error) : undefined;
		return words
			? [`  ${failure.graphId}: its newest run failed: ${words}`]
			: [];
	});
}

/** Each attached graph's newest run, when it failed. */
function newestFailuresOf(
	runs: Pick<Records["runs"], "list">,
	graphs: GraphRow[],
): NewestFailure[] {
	return graphs.flatMap(({ graphId, url }) => {
		const [newest] = runs.list({ graphId, limit: 1 });
		return newest?.status === "error" && newest.error
			? [{ graphId, url, error: newest.error }]
			: [];
	});
}

export interface DoctorReport {
	servers: DoctorServer[];
	auth: string;
	/** cost-cache#D11, #D34: the shipped table's date and source, the project's rows or why they were ignored. */
	prices: string;
	/** The project's settings file, and the sections it has. */
	settings?: string;
	instance: InstanceStanding | null;
	/** key-per-send#1251: whether the shell running doctor has the key. */
	labSends?: LabSendsWord;
	/** The project's `.env` a send's key may stand in. */
	keyFile?: string;
	/** The newer graph-bench npm holds, when it holds one (field-019#D8). */
	newerVersion?: string;
	/** graph-bench-connect#D5, #D22, V1-3: the project's `langgraph.json`, its checks and command; they never change the exit. */
	langgraphConfig: DoctorProject | null;
	/** The servers' folders below the project's when none is known to be its; empty otherwise. */
	severalServers?: string[];
	/** capture-hook#D12: the hook's own redaction run on a fake key; undefined without a project to run it in. */
	keyRedacted?: RedactionResult;
	/** Each live process writing a capture file, and the attached server it belongs to (null: another program, named by its command). */
	captureWriters: CaptureWriter[];
	/** T43: each app still running whose `gbench record` is gone. */
	outlivedApps?: OutlivedApp[];
	/** store-capture §5: `store capture: on`, or off with why (Node older than 22.15 / 23.5). */
	storeCapture?: string;
	/** T15b: `runs of <project> kept (all its checkouts)`; absent while its bench does not run. */
	recording?: string;
	/** H-1: `the hook lists <prefix> once per run (declared in gbench.json)`, the one call it makes to the app's store;
	 * absent with no store.seed declared. */
	declaredWalk?: string;
	/** L-d: the capture hooks' errors, the last one's place and graph, what fails and what to do; an older hook's folded
	 * into one line after; absent with none. */
	hookErrors?: string[];
	/** T87: servers running on one folder, sharing its `.langgraph_api/`. */
	sharedFolders?: string[];
	/** T78: macOS without `lsof`, whose servers can't be found by port. */
	listenersUnread?: string;
	/** True when any server is not up: exit 5 (D40 (1)). */
	anyServerDown: boolean;
	next: string[];
}

function authLine(
	headerHere: boolean,
	instanceHasHeader: boolean | undefined,
	servers: DoctorServer[],
	recordedNeeding: string[],
): string {
	if (headerHere && instanceHasHeader === false)
		return "auth: set here, not in the running bench";
	if (headerHere) return "auth: header set";
	// v3-F12: the same line in every doctor, `--url` or not: the records' servers needing credentials count too
	const needing =
		servers.find((server) => server.finding.kind === "needs-credentials")
			?.finding.asked ?? recordedNeeding[0];
	return needing
		? `auth: needed by ${needing}, ${AUTH_ENV} not set`
		: "auth: none needed";
}

function otherSchemeOf(url: string): string {
	return url.startsWith("https:")
		? `http:${url.slice("https:".length)}`
		: `https:${url.slice("http:".length)}`;
}

/** T125: the checks, an unreachable one dropped where an earlier one tried the same addresses and met the same. */
export function oncePerNews(checked: DoctorServer[]): DoctorServer[] {
	return checked.filter((server, index) => {
		const met = sameUnreachable(server);
		return (
			met === undefined ||
			checked.findIndex((other) => sameUnreachable(other) === met) === index
		);
	});
}

/** What an unreachable check met, by the addresses it tried and why: none for one that answered. */
function sameUnreachable({ finding }: DoctorServer): string | undefined {
	return finding.kind === "unreachable"
		? `${finding.why} ${[...finding.tried].sort().join(" ")}`
		: undefined;
}

/** graph-bench-connect V1-4: the project's own start command when a readable `langgraph.json` is found, else the generic hint. */
function startLineOf(project: DoctorProject | null): string {
	return project?.startCommand ?? START_SERVER_HINT;
}

function fixOf(server: DoctorServer, startLine: string): string[] | undefined {
	const { finding } = server;
	// a gone-only attachment has nothing to move or attach: it is detached (field-019#D20)
	if (server.goneOnly) return [gbenchLine("detach", finding.asked)];
	switch (finding.kind) {
		case "up": {
			const firstOwn = server.moved?.graphIds[0];
			return server.moved && firstOwn
				? [gbenchLine("attach", firstOwn, server.moved.answering)]
				: undefined;
		}
		case "needs-credentials":
			return credentialsFix;
		case "graphs-unreadable":
			return [gbenchLine("doctor", "--url", finding.asked)];
		case "unreachable":
			// v1-F9, v2-F8: an unhealthy server is restarted, and the bench sees it come back
			if (finding.why === "unhealthy")
				return [
					`restart your server at ${finding.tried[0] ?? finding.asked} in its project, then: gbench`,
				];
			// V9-2: something else answers there: never the start hint, which fits a silent address
			if (finding.why === "not-agent-server")
				return [
					notAgentServerNext(finding.tried[0] ?? finding.asked),
					"gbench",
				];
			// v1-F10: the URL on the scheme that answers
			if (finding.why === "scheme-mismatch")
				return [
					gbenchLine(
						"attach",
						otherSchemeOf(finding.tried[0] ?? finding.asked),
					),
				];
			// v1-F1, v3-F4: nothing or no Agent Server answered: the start hint, never a line that loops back here; then
			// the brief, which sees it come back (V8-10: an answer with an action ends on a next: line)
			return [startLine, "gbench"];
	}
}

/** D13, D24: the variable set where the bench starts, then the bench restarted (R9). */
const credentialsFix = [
	`set ${AUTH_ENV} in this shell, then: gbench --stop`,
	"gbench",
];

const nothingKnown: {
	servers: ServerRow[];
	graphs: GraphRow[];
	elsewhere: string[];
	recording?: string | undefined;
	declaredWalk?: string;
	hookErrors?: string[];
	failures: NewestFailure[];
} = { servers: [], graphs: [], elsewhere: [], failures: [] };

const portOf = (address: string): string =>
	/:(\d+)\/?$/.exec(address)?.[1] ?? "";

/** The ports of the dev servers running with reload on, as `running` tells. */
const reloadingPortsOf = (
	running: Awaited<ReturnType<typeof runningServers>>,
): Set<string> =>
	new Set(
		running
			.filter((server) => server.reloads)
			.flatMap((server) => server.urls.map(portOf)),
	);

/**
 * V3-12: the lines after an address `doctor --url` refused (`0`, `99999`): each attached server's own doctor line, or the
 * plain doctor that finds the servers, never a default port the project may not use.
 */
export function refusedAddressNextOf(folder: string, home?: string): string[] {
	const attached =
		Records.readFor(folder, { home }, (records) =>
			records.servers
				.list()
				.filter((server) => !isAppServer(server))
				.map((server) => server.url),
		) ?? [];
	return attached.length
		? attached.map((url) => gbenchLine("doctor", "--url", url))
		: ["gbench doctor"];
}

/** `--url` checks one server not attached (G1-D18); without it, every server the records know, else `127.0.0.1:2024` and `[::1]:2024`. */
export async function doctor(
	folder: string,
	opts: { url?: string; home?: string; from?: string },
): Promise<DoctorReport> {
	const authorization = process.env[AUTH_ENV];
	const headers: Record<string, string> = authorization
		? { authorization }
		: {};
	const known = () =>
		Records.readFor(folder, { home: opts.home }, (records) => ({
			servers: records.servers.list(),
			graphs: records.graphs.list(),
			elsewhere: records.servers.elsewhere(),
			failures: newestFailuresOf(records.runs, records.graphs.list()),
			// T101: the capture hooks' errors beside it, never only in a capture file
			recording: Recording.keptWordsOf(records),
			declaredWalk: Recording.declaredWalkWords(records),
			hookErrors: Recording.hookErrorsLines(records),
		})) ?? nothingKnown;
	const {
		servers: recordedServers,
		graphs: recordedGraphs,
		elsewhere,
		recording,
		declaredWalk,
		hookErrors,
		failures,
	} = opts.url === undefined ? known() : nothingKnown;
	// an app runs its graphs itself: no server is missing
	const isLookedFor = !discoveryOff() && !Project.isApp(folder);
	// T84: a server a `gbench record` of this project runs, on any port, before the default addresses
	const recordServed = isLookedFor
		? (await recordServedServers(folder, opts.home)).flatMap(
				({ urls }) => urls[0] ?? [],
			)
		: [];
	const asked =
		opts.url !== undefined
			? [opts.url]
			: recordedServers.length > 0
				? recordedServers.map((server) => server.url)
				: recordServed.length > 0
					? recordServed
					: isLookedFor
						? [...DEFAULT_SERVERS]
						: [];
	const [findings, instance, newerVersion, running] = await Promise.all([
		Promise.all(asked.map((url) => findingFor(url, headers))),
		Instance.read(folder),
		newerVersionOf({ benchHome: Instance.home(), current: GBENCH_VERSION }),
		// the dev servers running, as the process list tells; none where it is not read
		isLookedFor ? runningServers().catch(() => []) : [],
	]);
	const reloadingPorts = reloadingPortsOf(running);
	const ownGraphIdsOf = (url: string) =>
		recordedGraphs
			.filter((row) => row.url === url && row.state !== "gone")
			.map((row) => row.graphId)
			.sort();
	const movedFindings = await Promise.all(
		findings.map((finding) =>
			opts.url === undefined
				? movedOf(finding, headers, ownGraphIdsOf(finding.asked))
				: undefined,
		),
	);
	// The instance's states read after doctor's own checks, so both speak of the same moment.
	const now = known();
	const instanceStates = opts.url === undefined ? now.servers : [];
	const projectConfig = Project.find(folder, {
		...(opts.from ? { from: opts.from } : {}),
		served: recordedGraphs.map((graph) => graph.graphId),
	});
	// what was asked may be a bare address (`127.0.0.1:2024`): the hooks are read by the address tried, whole (T84)
	const hooks = Capture.hooksOfServers(findings.map(addressOf));
	const checked = findings.map((finding, index): DoctorServer => {
		const recorded = instanceStates.find(
			(server) => server.url === finding.asked,
		);
		const differs =
			instance?.state === "running" &&
			recorded &&
			recorded.state !== stateOf(finding);
		const served = finding.kind === "up" ? finding.graphs : [];
		const alsoServes = served.flatMap((graph) => {
			const attached = recordedGraphs.find(
				(row) => row.graphId === graph.graph_id,
			);
			return attached && attached.url !== finding.asked
				? [{ graphId: graph.graph_id, attachedFrom: attached.url }]
				: [];
		});
		const rows = recordedGraphs.filter((row) => row.url === finding.asked);
		const keyless = keylessLinesOf(failures, finding.asked);
		return {
			finding,
			alsoServes,
			...(rows.length > 0 && rows.every((row) => row.state === "gone")
				? { goneOnly: true }
				: {}),
			gone: recordedGraphs
				.filter((row) => row.url === finding.asked && row.state === "gone")
				.map((row) => row.graphId),
			...(differs ? { instanceSays: recorded.state } : {}),
			...(movedFindings[index] ? { moved: movedFindings[index] } : {}),
			...(reloadingPorts.has(portOf(finding.asked)) ? { reloads: true } : {}),
			...(recorded?.attachedAt ? { attachedAt: recorded.attachedAt } : {}),
			...(recorded?.attachedBy ? { attachedBy: recorded.attachedBy } : {}),
			...(keyless.length ? { keyless } : {}),
			...(finding.kind === "up" && projectConfig
				? {
						capture: Capture.stateOf(
							folder,
							projectConfig,
							finding.graphs,
							opts.home,
							hooks.get(addressOf(finding)),
							finding.asked,
						),
						loadedHook: hooks.get(addressOf(finding)),
					}
				: {}),
		};
	});
	// T125: two addresses that tried the same ones and met the same nothing (2024 on both loopbacks) are said once
	const servers = oncePerNews(checked);
	// D40 (1): the exit speaks of the recorded servers, or of the one --url names (R10)
	// graph-bench-connect#D22, V1-1: with nothing recorded, exit 5 when none of the default addresses answered
	const judged = opts.url !== undefined || recordedServers.length > 0;
	const down = (server: DoctorServer) =>
		server.finding.kind !== "up" ||
		server.moved !== undefined ||
		server.goneOnly === true;
	const anyServerDown = judged
		? servers.some(down)
		: servers.length > 0 && servers.every(down);
	// the project's graphs served by a server that answers: no other one is to be started
	const servedAt = servers.find(
		(server) =>
			server.finding.kind === "up" &&
			server.finding.graphs.some((graph) =>
				projectConfig?.graphs.some((own) => own.id === graph.graph_id),
			),
	)?.finding.asked;
	const project = projectOf(
		projectConfig,
		servedAt,
		folder,
		await startPort({
			list: () => recordedServers,
			elsewhere: () => elsewhere,
		}),
	);
	const recordedNeeding = now.servers
		.filter((server) => server.state === "needs-credentials")
		.map((server) => server.url);
	const auth = authLine(
		Boolean(authorization),
		instance?.state === "running" ? instance.authHeader : undefined,
		servers,
		recordedNeeding,
	);
	// D24 (v1-F8): a server `--url` checked that answers and is not attached yet: attach it
	const attachedUrls = new Set(now.graphs.map((graph) => graph.url));
	const toAttach = servers.find(
		(server) =>
			opts.url !== undefined &&
			server.finding.kind === "up" &&
			!attachedUrls.has(server.finding.info.url),
	);
	const fix =
		servers
			.map((server) => fixOf(server, startLineOf(project)))
			.find((lines) => lines !== undefined) ??
		(toAttach?.finding.kind === "up"
			? [gbenchLine("attach", toAttach.finding.info.url)]
			: undefined);
	const authFix =
		auth === "auth: set here, not in the running bench"
			? ["gbench --stop", "gbench"]
			: undefined;
	const listenersUnread = isLookedFor ? listenersUnreadLine() : undefined;
	const sharedFolders = sharedFolderLines(running);
	const keyFile = keyFileOf(Records.recordsFolderOf(folder));
	const captureWriters = Capture.writers(
		folder,
		[
			...new Set([
				...now.servers.map((server) => server.url),
				...servers.map((server) => addressOf(server.finding)),
			]),
		],
		opts.home,
	);
	return {
		servers,
		auth,
		prices: Cost.pricesLine(folder),
		settings: Versions.settingsLineOf(folder),
		instance,
		labSends: labSendsOf(sendEnvOf(process.env, keyFile)),
		keyFile,
		...(newerVersion ? { newerVersion } : {}),
		langgraphConfig: project,
		severalServers: project ? [] : Project.several(folder),
		keyRedacted: projectConfig
			? await Capture.redactionOf(projectConfig)
			: undefined,
		captureWriters,
		outlivedApps: appsOutlivingTheirRecord(),
		...(recording ? { recording } : {}),
		...(declaredWalk ? { declaredWalk } : {}),
		...(hookErrors?.length ? { hookErrors } : {}),
		// the bench's own Node can hold the store hook; whether a server does is what its line above says (T39)
		storeCapture: Capture.withPythonStoreGap(
			storeCaptureOf(
				Capture.storeCaptureHereOf(
					servers.some(({ capture }) => capturesTheStore(capture)),
					Records.captureFolder(folder, { home: opts.home }),
				),
				servers.flatMap(({ finding: { asked }, capture }) =>
					capture && capturesTheStore(capture)
						? [
								{
									server: asked,
									hook:
										hooks.get(asked) ??
										captureWriters.find((writer) => writer.server === asked)
											?.loaded?.hook,
									called: capture.kind === "active",
								},
							]
						: [],
				),
			),
			folder,
			projectConfig,
		),
		...(sharedFolders.length ? { sharedFolders } : {}),
		...(listenersUnread ? { listenersUnread } : {}),
		anyServerDown,
		next: authFix ?? fix ?? ["gbench"],
	};
}

interface DoctorProject {
	configFile: string;
	language: "js" | "python";
	graphs: string[];
	/** Absent when the file does not parse: no command is offered for a config that can't serve (V1-7). */
	startCommand?: string;
	/** The server that answers with the project's graphs: no command to start another is offered. */
	servedAt?: string;
	problems: string[];
}

function projectOf(
	config: LangGraphJson | null,
	servedAt: string | undefined,
	folder: string,
	port: number,
): DoctorProject | null {
	if (!config) return null;
	return {
		configFile: config.configFile,
		language: config.language,
		graphs: config.graphs.map((graph) => graph.id),
		...(servedAt ? { servedAt } : {}),
		...(config.unreadable
			? {}
			: {
					// T125: the brief's one line, in record form where the store capture can work
					startCommand: Capture.servedRecordedLine(
						config.language,
						Project.startCommand(config, folder, port),
					),
				}),
		problems: Project.problems(config),
	};
}

function projectLines(
	project: DoctorProject | null,
	several: string[],
): string[] {
	if (!project)
		return [
			several.length
				? `project: several servers below, none attached: ${several.join(", ")}`
				: "project: app (no langgraph.json): its own process's graph calls are captured, see gbench capture",
		];
	return [
		`project: ${project.configFile} (${project.language}), graphs ${project.graphs.join(", ") || "none"}`,
		...(project.problems.length === 0
			? ["project: langgraph.json checks pass"]
			: project.problems.map((problem) => `project: ${problem}`)),
		...(project.servedAt
			? [`project: served at ${project.servedAt}`]
			: project.startCommand
				? [`project: serve it with: ${project.startCommand}`]
				: []),
	];
}

const RELOAD_ADVICE =
	"  serves with reload on: for an agent, restart it with --no-reload (its file watcher costs memory and startup, and restarts it on file writes)";

function graphsLine(graphs: Graph[]): string {
	if (graphs.length === 0)
		return "  serves no graph: a graph may fail to import, see your server's console";
	// v3-F18: by graph_id, as attach and the brief list them (D40 (6))
	return [...graphs]
		.sort((left, right) => left.graph_id.localeCompare(right.graph_id))
		.map(
			(graph) => `  graph ${graph.graph_id}  (assistant ${graph.assistant_id})`,
		)
		.join("\n");
}

/** The address asked and the one that answered, when another loopback host answered (v3-F5). */
function answeredAt(finding: ServerFinding & { info: ServerInfo }): string {
	const asked = finding.asked;
	const sameHost =
		finding.info.url === asked || finding.info.url.endsWith(`//${asked}`);
	return sameHost || /^\d+$/.test(asked)
		? finding.info.url
		: `${finding.info.url} (asked ${asked}, answered at ${new URL(finding.info.url).hostname})`;
}

/** The server answers at a host the bench does not watch (field-019#D15). */
const movedWords = (moved: { recorded: string; answering: string }): string =>
	`${moved.recorded}  the server moved: ${moved.recorded} silent, ${moved.answering} answers`;

/** v3-F5: a server lists the graphs attached from it; one attached from another server is "also serves" alone. */
function findingLines(
	finding: ServerFinding,
	attachedElsewhere: Set<string>,
): string {
	switch (finding.kind) {
		case "up": {
			const { info } = finding;
			return `${answeredAt(finding)}  ${info.language} ${info.version}  up on ${new URL(info.url).hostname} (${info.liveness} answered)\n${graphsLine(finding.graphs.filter((graph) => !attachedElsewhere.has(graph.graph_id)))}`;
		}
		case "needs-credentials":
			return `${answeredAt(finding)}  ${finding.info.language} ${finding.info.version}  needs credentials: /assistants/search refused; set ${AUTH_ENV}, then gbench --stop and gbench`;
		case "graphs-unreadable":
			return `${answeredAt(finding)}  ${finding.info.language} ${finding.info.version}  up, but /assistants/search answered ${finding.status}`;
		case "unreachable":
			return `${finding.tried[0] ?? finding.asked}  ${unreachableWords[finding.why]}\n  tried ${finding.tried.join(", ")}${finding.why === "refused" ? `\n  ${START_SERVER_HINT}` : ""}`;
	}
}

function serverLines(server: DoctorServer): string {
	return [
		server.goneOnly
			? `${server.finding.asked}  nothing attached from it is served any more`
			: server.moved && server.finding.kind === "up"
				? // its own graphs only: the answering URL's others are another server's
					`${movedWords(server.moved)}\n${graphsLine(server.finding.graphs.filter((graph) => server.moved?.graphIds.includes(graph.graph_id)))}`
				: findingLines(
						server.finding,
						new Set(server.alsoServes.map((graph) => graph.graphId)),
					),
		...(server.instanceSays
			? [`  the running bench says: ${server.instanceSays}`]
			: []),
		...server.gone.map(
			(graphId) =>
				`  ${graphId}: not served by ${server.finding.asked} any more`,
		),
		...server.alsoServes.map(
			(graph) => `  ${alsoServesLine(graph, server.finding.asked)}`,
		),
		...(server.capture
			? [`  ${serverCaptureText(server.capture, server.loadedHook)}`]
			: []),
		...(server.keyless ?? []),
		...(server.reloads ? [RELOAD_ADVICE] : []),
	].join("\n");
}

/** US7: whether the hook's redaction held on the fake key, said plainly. */
function keyRedactedLine(result: RedactionResult | undefined): string {
	if (!result) return "key redacted: not tested (no langgraph.json here)";
	switch (result.kind) {
		case "held":
			return "key redacted: yes";
		case "leaked":
			return "key redacted: NO, the hook wrote the fake key: turn capture off (gbench capture off)";
		case "not-run":
			return `key redacted: not tested (${result.why})`;
	}
}

/**
 * calls#D20, after the servers: what the bench can see of calls. Where the hook is active the calls are captured; where it
 * is loaded and no call has come yet, the server's own capture line says it all and nothing is added (the old
 * "outside LangChain" line would deny what the hook is about to read); otherwise the stream's limit is told.
 */
function callsLineOf(servers: DoctorServer[]): string[] {
	const kinds = servers.map((server) => server.capture?.kind);
	if (kinds.includes("active")) return [CALLS_CAPTURED_LINE];
	if (kinds.includes("loaded")) return [];
	return [CALLS_NOT_SEEN_LINE];
}

export function doctorText(report: DoctorReport): string {
	return [
		...report.servers.map(serverLines),
		...(report.servers.length
			? callsLineOf(report.servers)
			: ["no server attached, and none looked for"]),
		...(report.sharedFolders ?? []),
		...(report.listenersUnread ? [report.listenersUnread] : []),
		...report.captureWriters.map(
			(writer) => `capture writer ${Capture.writerWords(writer)}`,
		),
		...report.captureWriters.flatMap((writer) => serverHookLines(writer)),
		...(report.outlivedApps ?? []).map((app) => outlivedAppLine(app)),
		...(report.storeCapture ? [report.storeCapture] : []),
		...(report.recording ? [report.recording] : []),
		...(report.declaredWalk ? [report.declaredWalk] : []),
		...(report.hookErrors ?? []),
		report.auth,
		keyRedactedLine(report.keyRedacted),
		...(report.settings ? [report.settings] : []),
		report.prices,
		...instanceLines(report.instance),
		...(report.newerVersion
			? [newerVersionLine(report.newerVersion, GBENCH_VERSION)]
			: []),
		...projectLines(report.langgraphConfig, report.severalServers ?? []),
		// key-per-send#1251: last, as a send from this shell would go (doctor runs in the CLI)
		sendsLineOf(report.labSends ?? "not set", report.keyFile),
	].join("\n");
}
