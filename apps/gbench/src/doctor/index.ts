// `gbench doctor` (plan D24, D40, D32): one line per server the records know, checked live by doctor itself, the
// instance's own state beside it when they differ, the auth line, and the instance. Starts nothing.
import type { LabSendsWord } from "@graph-bench/contracts";
import {
	AgentServer,
	AssistantsRefused,
	type Graph,
	type ServerInfo,
	type Unreachable,
} from "@graph-bench/langgraph";
import {
	appsOutlivingTheirRecord,
	Capture,
	type CaptureState,
	type CaptureWriter,
	captureStateText,
	type OutlivedApp,
	outlivedAppLine,
	type RedactionResult,
} from "../capture";
import { Cost } from "../cost";
import {
	AUTH_ENV,
	alsoServesLine,
	DEFAULT_SERVERS,
	discoveryOff,
	recordServedServers,
	runningServers,
	sharedFolderLines,
	startPort,
	unreachableWords,
} from "../discovery";
import { Instance, type InstanceStanding } from "../instance";
import { gbenchLine } from "../lib/command-lines";
import { START_SERVER_HINT } from "../lib/langgraph-dev-command";
import { listenersUnreadLine } from "../lib/process-table";
import { labSendsOf, sendsLineOf } from "../lib/send-key";
import { GBENCH_VERSION } from "../lib/version";
import { type LangGraphJson, Project } from "../project";
import { Recording } from "../recording";
import { type GraphRow, Records, type ServerRow } from "../records";
import {
	CALLS_CAPTURED_LINE,
	CALLS_NOT_SEEN_LINE,
	DOCTOR_CONNECT_TIMEOUT_MS,
} from "./consts";
import { newerVersionLine, newerVersionOf } from "./newer-version";
import {
	instanceLines,
	serverHookLines,
	storeCaptureOf,
} from "./standing-lines";

export { MalformedServerAddress } from "@graph-bench/langgraph";

export type ServerFinding =
	| { kind: "up"; asked: string; info: ServerInfo; graphs: Graph[] }
	| { kind: "needs-credentials"; asked: string; info: ServerInfo }
	| {
			kind: "graphs-unreadable";
			asked: string;
			info: ServerInfo;
			status: number;
	  }
	| {
			kind: "unreachable";
			asked: string;
			tried: string[];
			why: Unreachable["why"];
	  };

export interface DoctorServer {
	finding: ServerFinding;
	/** The running instance's own state of this server when it differs from doctor's (only it can say reloading). */
	instanceSays?: string;
	/** Graphs this server serves whose `graph_id` is attached from another URL (D1). */
	alsoServes: Array<{ graphId: string; attachedFrom: string }>;
	/** Graphs attached from this server that it no longer serves, kept with their history (D12). */
	gone: string[];
	/** capture-hook#D12, D29: what the capture hooks report for this server, when it is up. */
	capture?: CaptureState;
	/** The recorded URL is silent and another loopback host answers it (field-019#D15, US9). */
	moved?: { recorded: string; answering: string; graphIds: string[] };
	/** Every graph the records attach from this server is gone: nothing to move or attach, only to detach (field-019#D20). */
	goneOnly?: boolean;
	/** T29: served with reload on, its process tree says; an agent's server runs with `--no-reload`. */
	reloads?: true;
	/** How and when the bench first attached this server, as its record says (field-019#D7); absent before 0.1.9. */
	attachedAt?: string;
	attachedBy?: "argument" | "probe" | "attach";
}

export interface DoctorReport {
	servers: DoctorServer[];
	auth: string;
	/** cost-cache#D11, #D34: the shipped table's date and source, the project's rows or why they were ignored. */
	prices: string;
	instance: InstanceStanding | null;
	/** key-per-send#1251: whether the shell running doctor has the key. */
	labSends?: LabSendsWord;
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
	/** T15b: `recording on for <project> (all its checkouts)`, or off; absent with no records yet. */
	recording?: string;
	/** T87: servers running on one folder, sharing its `.langgraph_api/`. */
	sharedFolders?: string[];
	/** T78: macOS without `lsof`, whose servers can't be found by port. */
	listenersUnread?: string;
	/** True when any server is not up: exit 5 (D40 (1)). */
	anyServerDown: boolean;
	next: string[];
}

/**
 * `connect` may answer through `localhost`; the host that answered is the literal one that does (field-019#D15, #D20):
 * `127.0.0.1` first, then `[::1]`, `localhost` kept only when neither does.
 */
async function literalHostOf(
	info: ServerInfo,
	headers: Record<string, string>,
): Promise<ServerInfo> {
	if (new URL(info.url).hostname !== "localhost") return info;
	for (const host of ["127.0.0.1", "[::1]"]) {
		const literal = new URL(info.url);
		literal.hostname = host;
		const url = literal.toString().replace(/\/+$/, "");
		if ((await AgentServer.probe({ url, headers })).ok) return { ...info, url };
	}
	return info;
}

async function findingFor(
	asked: string,
	headers: Record<string, string>,
): Promise<ServerFinding> {
	const server = await AgentServer.connect(asked, {
		headers,
		timeoutMs: DOCTOR_CONNECT_TIMEOUT_MS,
	});
	if (!server.ok)
		return { kind: "unreachable", asked, tried: server.tried, why: server.why };
	const info = await literalHostOf(server.info, headers);
	try {
		return {
			kind: "up",
			asked,
			info,
			graphs: await server.graphs(),
		};
	} catch (error) {
		if (!(error instanceof AssistantsRefused)) throw error;
		switch (error.why) {
			case "needs-credentials":
				return { kind: "needs-credentials", asked, info };
			case "failed":
				return {
					kind: "graphs-unreadable",
					asked,
					info,
					status: error.status,
				};
		}
	}
}

/** The address a finding speaks of, whole: what was asked may be a bare port. */
const addressOf = (finding: ServerFinding): string =>
	"info" in finding ? finding.info.url : (finding.tried[0] ?? finding.asked);

/** doctor's own word for a finding, in the records' vocabulary, to compare with the instance's. */
function stateOf(finding: ServerFinding): string {
	switch (finding.kind) {
		case "up":
			return "up";
		case "graphs-unreadable":
			return "unhealthy";
		case "needs-credentials":
			return "needs-credentials";
		case "unreachable":
			return finding.why === "unhealthy" ? "unhealthy" : "cant-reach";
	}
}

/**
 * A recorded server that answers on another loopback host (field-019#D15): `connect` tries the recorded URL first, so
 * an answer elsewhere means the recorded one is silent. Said only for a server with graphs of its own, not gone and not
 * already attached on the answering URL (`ownGraphIds`, #D20 (2)).
 */
export async function movedOf(
	finding: ServerFinding,
	headers: Record<string, string>,
	ownGraphIds: string[],
): Promise<DoctorServer["moved"]> {
	if (finding.kind !== "up" || ownGraphIds.length === 0) return undefined;
	const recorded = finding.asked.replace(/\/+$/, "");
	const answering = finding.info.url.replace(/\/+$/, "");
	if (
		!URL.canParse(recorded) ||
		new URL(recorded).host === new URL(answering).host
	)
		return undefined;
	const silent = !(await AgentServer.probe({ url: recorded, headers })).ok;
	return silent ? { recorded, answering, graphIds: ownGraphIds } : undefined;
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
			// v1-F10: the URL on the scheme that answers
			if (finding.why === "scheme-mismatch")
				return [
					gbenchLine(
						"attach",
						otherSchemeOf(finding.tried[0] ?? finding.asked),
					),
				];
			// v1-F1, v3-F4: nothing or no Agent Server answered: the start hint alone, never a line that loops back here
			return [startLine];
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
	recording?: string;
} = { servers: [], graphs: [], elsewhere: [] };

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
			// T101: the capture hooks' errors beside it, never only in a capture file
			recording: `${Recording.onSinceOf(records) ?? "recording: off"}${Recording.hookErrorsSaid(records)}`,
		})) ?? nothingKnown;
	const {
		servers: recordedServers,
		graphs: recordedGraphs,
		elsewhere,
		recording,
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
			...(finding.kind === "up" && projectConfig
				? {
						capture: Capture.stateOf(
							folder,
							projectConfig,
							finding.graphs,
							undefined,
							hooks.has(addressOf(finding)),
						),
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
		instance,
		labSends: labSendsOf(process.env),
		...(newerVersion ? { newerVersion } : {}),
		langgraphConfig: project,
		severalServers: project ? [] : Project.several(folder),
		keyRedacted: projectConfig
			? await Capture.redactionOf(projectConfig)
			: undefined,
		captureWriters,
		outlivedApps: appsOutlivingTheirRecord(),
		...(recording ? { recording } : {}),
		// the bench's own Node can hold the store hook; whether a server does is what its line above says (T39)
		storeCapture: storeCaptureOf(
			Capture.storeCaptureHereOf(
				servers.some(
					({ capture }) =>
						capture?.kind === "loaded" || capture?.kind === "active",
				),
			),
			servers.flatMap(({ finding: { asked }, capture }) =>
				capture?.kind === "loaded" || capture?.kind === "active"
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
		...(server.capture ? [`  ${captureStateText(server.capture)}`] : []),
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
		...report.captureWriters.flatMap((writer) =>
			serverHookLines(writer, report.langgraphConfig?.startCommand),
		),
		...(report.outlivedApps ?? []).map((app) => outlivedAppLine(app)),
		...(report.storeCapture ? [report.storeCapture] : []),
		...(report.recording ? [report.recording] : []),
		report.auth,
		keyRedactedLine(report.keyRedacted),
		report.prices,
		...instanceLines(report.instance),
		...(report.newerVersion
			? [newerVersionLine(report.newerVersion, GBENCH_VERSION)]
			: []),
		...projectLines(report.langgraphConfig, report.severalServers ?? []),
		// key-per-send#1251: last, from this shell's own environment (doctor runs in the CLI)
		sendsLineOf(report.labSends ?? "not set"),
	].join("\n");
}
