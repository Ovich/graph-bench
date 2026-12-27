// The `attach` and `brief` verbs' handlers (plan §4, D1, D13, D23, D40): text, `next:` and exit, rendered here.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import {
	EXIT,
	resumeLineOf,
	type ServerStatusWords,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import type { Unreachable } from "@graph-bench/langgraph";
import { Capture } from "../capture";
import { gbenchLine, oneLine, pathFromCaller } from "../lib/command-lines";
import { filesNamed } from "../lib/given-text";
import { START_SERVER_HINT } from "../lib/langgraph-dev-command";
import { aboutAddress, answerOf } from "../lib/verb-answers";
import type {
	VerbContext,
	VerbHandler as VerbHandlerOf,
} from "../lib/verb-handler";
import { Project } from "../project";
import { Recording } from "../recording";
import type { Records } from "../records";

type InstanceContext = VerbContext<Records>;
type VerbHandler = VerbHandlerOf<Records>;

import {
	type AttachedServers,
	type AttachOutcome,
	type AttachRefusal,
	FOUND_HERE,
	type FoundServers,
	openDiscovery,
	type ServerView,
} from "./attached-servers";
import {
	alsoServesLine,
	heldByWords,
	isGraphServedNow,
	isServedNow,
	servedGraphIds,
	withServedFlags,
} from "./brief-serving";
import {
	AUTH_ENV,
	BRIEF_APP_RUNS_NAMED,
	BRIEF_NOTICES_MAX,
	BRIEF_ROWS_MOST,
	LAST_BRIEF_RUN,
	LAST_BRIEF_SEQ,
} from "./consts";
import { firstRunLine } from "./graph-input";
import {
	isUsualPortUnexplained,
	sharedFolderLines,
	startPort,
} from "./running-servers";
import { appProjectLine, serverStatusOf } from "./status-words";
import { notAgentServerNext, unreachableWords } from "./unreachable-words";

/** D13: the variable set in the shell that starts the bench, then the bench restarted (R9). */
const credentialsNext = [
	`set ${AUTH_ENV} in this shell, then: gbench --stop`,
	"gbench",
];

/** v3-F18, D40 (6): graphs said in graph_id order, refused ones as attached ones. */
function inGraphIdOrder<G extends { graphId: string }>(graphs: G[]): G[] {
	return [...graphs].sort((left, right) =>
		left.graphId.localeCompare(right.graphId),
	);
}

function discoveryOf(context: InstanceContext): AttachedServers {
	return openDiscovery(context.records, context);
}

/** A served graph_id the bench does not attach (SECURITY.md): it would go bare into addresses and command lines. */
const UNSAFE_GRAPH_WORDS =
	"not attached, its graph_id holds a character a command line can't carry";
const UNSAFE_GRAPH_HINT =
	"hint: name the graph in its langgraph.json with letters, digits, _ . - only, then attach again";

/** The first graph's first run (fixes#D7): `--input '@example'` only when buildable. */
async function firstRunLineOf(
	context: InstanceContext,
	discovery: AttachedServers,
	outcome: AttachOutcome,
): Promise<string | undefined> {
	if (outcome.kind !== "attached") return undefined;
	const first = firstGraphId(outcome);
	return first === undefined
		? undefined
		: firstRunLine(discovery, context.records, first);
}

/** The first graph of an attach, by `graph_id` in alphabetical order (D40 (6)). */
function firstGraphId(
	outcome: AttachOutcome & { kind: "attached" },
): string | undefined {
	return outcome.attached.map((graph) => graph.graphId).sort()[0];
}

function attachAnswer(
	context: InstanceContext,
	address: string,
	outcome: AttachOutcome,
	firstRun: string | undefined,
): VerbAnswer {
	switch (outcome.kind) {
		case "unreachable":
			return answerOf(
				context,
				"attach",
				`${outcome.tried[0] ?? address}  ${unreachableWords[outcome.why]}\n  tried ${outcome.tried.join(", ")}`,
				// v3-F4: nothing or no Agent Server answered: the start hint alone, never doctor, which points back here
				attachNextOf(outcome.why, outcome.tried[0] ?? address),
				EXIT.serverUnreachable,
				outcome,
			);
		case "needs-credentials":
			return answerOf(
				context,
				"attach",
				`${outcome.server.url}  ${outcome.server.language}  needs credentials: recorded with no graphs; set ${AUTH_ENV} and restart the bench`,
				credentialsNext,
				EXIT.serverUnreachable,
				outcome,
			);
		case "graphs-unreadable":
			return answerOf(
				context,
				"attach",
				`${outcome.server.url}  up, but /assistants/search answered ${outcome.status}`,
				[gbenchLine("doctor", "--url", outcome.server.url)],
				EXIT.serverUnreachable,
				outcome,
			);
		case "unknown-graph":
			return answerOf(
				context,
				"attach",
				`${address} does not serve ${oneLine(outcome.graphId)}`,
				[gbenchLine("doctor", "--url", address)],
				EXIT.refused,
				outcome,
			);
		case "unsafe-graph":
			return answerOf(
				context,
				"attach",
				`${oneLine(outcome.graphId)}: ${UNSAFE_GRAPH_WORDS}`,
				[gbenchLine("doctor", "--url", address)],
				EXIT.refused,
				outcome,
			);
		case "attached": {
			const url = outcome.server.url;
			// nothing attached: the refusal leads, and is the Activity's line (v2-F3)
			const lines = [
				...(outcome.attached.length > 0
					? [
							`attached ${outcome.attached.length} graph${outcome.attached.length === 1 ? "" : "s"} from ${url} (${outcome.server.language})`,
						]
					: []),
				...outcome.attached.map((graph) => `  ${graph.graphId}  ${graph.url}`),
				...inGraphIdOrder(outcome.refused).map(
					(graph) =>
						`${graph.graphId}: not attached, ${heldByWords(graph.attachedFrom)}${attachedWords(graph)}`,
				),
				...[...outcome.unsafe]
					.sort()
					.map((graphId) => `${oneLine(graphId)}: ${UNSAFE_GRAPH_WORDS}`),
				...(outcome.unsafe.length > 0 ? [UNSAFE_GRAPH_HINT] : []),
			];
			const first = firstGraphId(outcome);
			const next = [
				// detach first: attaching again from here would meet the same refusal while its holder answers (field-019#D20)
				...inGraphIdOrder(outcome.refused).flatMap((graph) => [
					gbenchLine("detach", graph.graphId),
					gbenchLine("attach", graph.graphId, url),
				]),
				...(first
					? [firstRun ?? gbenchLine("show", first), "gbench doctor"]
					: []),
			];
			return answerOf(
				context,
				"attach",
				lines.join("\n"),
				next,
				first ? EXIT.done : EXIT.refused,
				outcome,
			);
		}
	}
}

const ATTACHED_BY_WORDS = {
	argument: "the URL given to gbench",
	probe: "the start probe",
	attach: "gbench attach",
} as const;

/** ` (attached 14:05 by the start probe)`: who attached the server a graph stays with, as its row says (field-019#D7); a row from before 0.1.9 has none. */
function attachedWords(
	graph: Pick<AttachRefusal, "attachedAt" | "attachedBy">,
): string {
	if (!graph.attachedAt || !graph.attachedBy) return " (attached before 0.1.9)";
	const time = new Date(graph.attachedAt);
	const clock = `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}`;
	return ` (attached ${clock} by ${ATTACHED_BY_WORDS[graph.attachedBy]})`;
}

/** `gbench detach <url>|<graph_id>` (field-019#D16): the attachment goes, its runs, labs and captures stay. */
export const detachVerb: VerbHandler = (context, request: VerbRequest) => {
	const [target] = request.args;
	const discovery = discoveryOf(context);
	if (target === undefined || request.args.length > 1)
		return Promise.resolve(
			answerOf(
				context,
				"detach",
				"detach needs one server URL or one graph_id",
				["gbench detach <url>|<graph_id>"],
				EXIT.refused,
				{ refused: "no target" },
			),
		);
	const outcome = discovery.detach(target);
	if (outcome.kind === "unknown-target")
		return Promise.resolve(
			answerOf(
				context,
				"detach",
				`${oneLine(target)}: not attached`,
				outcome.attached.length > 0
					? outcome.attached.map((url) => gbenchLine("detach", url))
					: ["gbench"],
				EXIT.refused,
				outcome,
			),
		);
	const runs = outcome.graphIds.reduce(
		(sum, graphId) => sum + context.records.runs.countOf(graphId),
		0,
	);
	return Promise.resolve(
		answerOf(
			context,
			"detach",
			`detached ${outcome.what} · its ${runs} runs stay readable`,
			["gbench"],
			EXIT.done,
			{ ...outcome, runs },
		),
	);
};

/** `gbench attach <url>` or `gbench attach <graph_id> <url>` (D1). */
export const attachVerb: VerbHandler = async (
	context,
	request: VerbRequest,
) => {
	const [first, second] = request.args;
	if (first === undefined || request.args.length > 2)
		return answerOf(
			context,
			"attach",
			"attach needs a server's URL or port, or a graph_id and a URL",
			["gbench attach http://localhost:2024"],
			EXIT.refused,
			{ refused: "no address" },
		);
	const discovery = discoveryOf(context);
	const outcome =
		second === undefined
			? await discovery.attach(first, "attach")
			: await discovery.repoint(first, second);
	const answer = attachAnswer(
		context,
		second ?? first,
		outcome,
		await firstRunLineOf(context, discovery, outcome),
	);
	return second !== undefined && answer.exit === 0
		? aboutAddress(context, answer, first)
		: answer;
};

function fixesOf(server: ServerView): string[] {
	switch (server.reachability.kind) {
		case "up":
			return [];
		// V8-10: not answering now, reloading or stopped: doctor's read of it is the next line, never only the person's yes
		case "reloading":
			return [gbenchLine("doctor", "--url", server.url)];
		case "needs-credentials":
			return credentialsNext;
		case "cant-reach":
			// D12, D15: by URL, its graphs being folded and never named by a `next:` (field-fixes#D1); F-status: it is
			// attached already, so doctor's read of it, and a moved server's re-attach as a hint (R7)
			return server.graphs[0]
				? [
						gbenchLine("doctor", "--url", server.url),
						"if your server moved: gbench attach with its new URL",
					]
				: [gbenchLine("doctor", "--url", server.url)];
		case "unhealthy":
			// a restart is the fix; the bench sees it come back by itself (R6)
			return [
				`restart your server at ${server.url} in its project, then: gbench`,
			];
		case "not-agent-server":
			return [notAgentServerNext(server.url)];
	}
}

/** v3-F4: nothing answered: the start hint alone, never doctor, which points back here; V9-2: something else answered: its own fix. */
function attachNextOf(why: Unreachable["why"], address: string): string[] {
	switch (why) {
		case "unhealthy":
		case "scheme-mismatch":
			return [gbenchLine("doctor", "--url", address)];
		case "not-agent-server":
			return [notAgentServerNext(address)];
		default:
			return [START_SERVER_HINT];
	}
}

/** field-fixes#D1: served servers first, as before; what each server does not serve now folded into one line after its graphs (field-fixes-2#D1). */
function briefText(
	servers: ServerView[],
	words: Record<string, ServerStatusWords>,
): string {
	const servedFirst = [
		...servers.filter(isServedNow),
		...servers.filter((server) => !isServedNow(server)),
	];
	const serverLines = servedFirst.flatMap((server) => {
		const said = words[server.url];
		return [
			`${server.url}  ${server.language}  ${said?.state ?? ""}`,
			...server.graphs
				.filter((graph) => isGraphServedNow(server, graph))
				.map((graph) => `  ${graph.graphId}`),
			...(said?.capture ? [`  ${said.capture}`] : []),
			...(isServedNow(server)
				? server.alsoServes.map(
						(graph) => `  ${alsoServesLine(graph, server.url)}`,
					)
				: []),
			...(said?.notServed ? [`  ${said.notServed}`] : []),
			...(said?.lastSeen ? [`  ${said.lastSeen}`] : []),
		];
	});
	return serverLines.join("\n");
}

/** The bare `gbench [<url>]` (D23): attach the URL if given, else, while none is, the server found for this checkout; then brief. */
export const briefVerb: VerbHandler = async (context, request) => {
	const discovery = discoveryOf(context);
	const url = request.args[0];
	// v3-F16: a bare `gbench <url>` says what it attached, before the brief
	let attachedText: string | undefined;
	if (url !== undefined) {
		const outcome = await discovery.attach(url, "argument");
		const attached = attachAnswer(
			context,
			url,
			outcome,
			await firstRunLineOf(context, discovery, outcome),
		);
		if (attached.exit !== 0) return attached;
		attachedText = attached.text;
	} else if (discovery.isEmpty()) {
		const look = () => discovery.attachFound(!context.checkouts?.several());
		let found = await look();
		if (
			discovery.isEmpty() &&
			!found.own.length &&
			found.known &&
			(await isUsualPortUnexplained(
				[...found.known, ...context.records.servers.elsewhere()],
				context.listening?.(),
			))
		)
			found = await look();
		if (discovery.isEmpty()) return notAttachedAnswer(context, found);
	}
	// asked now: the watch's states are up to its grace old, and an instance just started has only the last one's
	const servers = await discovery.viewNow();
	// field-fixes#D1: every `next:` names a served graph; a down server's fix leads only while nothing is served
	const servedIds = servedGraphIds(servers);
	const firstGraph = servedIds[0];
	const fixes = firstGraph
		? undefined
		: servers.map(fixesOf).find((lines) => lines.length > 0);
	const { notices, waiting, isFirst } = noticesSinceLastBrief(context);
	// D23: the first fix, a server's, then a thread still waiting on its resume, before a new run (v1-F2)
	// v1-F19: a thread waiting from before the last brief still comes before a new run
	const waitingNow = waiting ?? newestWaitingThread(context);
	const stillWaiting =
		waitingNow && servedIds.includes(waitingNow.graphId)
			? waitingNow
			: undefined;
	// T15: the first is never a paid run: the thread read before its resume, a graph's first input before a run
	const waitingAt =
		stillWaiting && `${stillWaiting.graphId}/thread:${stillWaiting.threadId}`;
	const next = fixes
		? fixes
		: stillWaiting && waitingAt
			? [gbenchLine("show", waitingAt), resumeLineOf(waitingAt, stillWaiting)]
			: firstGraph
				? [gbenchLine("show", firstGraph, "--input-example")]
				: [];
	// V1-22: what the text says of capture, the envelope carries too, per server served, as doctor --json does
	// T84: a server whose process loaded the hook is hooked before its first graph call, as doctor says
	const hooked = Capture.hooksOfServers(
		servers.filter(isServedNow).map((server) => server.url),
	);
	const { words, captures } = serverStatusOf(context, servers, hooked);
	const storeIdle = Recording.keepHookSettings(context.records);
	const text = [
		...(attachedText ? [attachedText] : []),
		briefText(servers, words),
		Recording.briefLine(context.records, storeIdle),
		...clearedOnceLine(context.records),
		// a first brief says what is there, above, with no last one to compare to (V1-40)
		...(notices.length
			? ["since the last brief:", ...notices.map((line) => `  ${line}`)]
			: isFirst
				? []
				: ["nothing new since the last brief"]),
	].join("\n");
	// F-status: exit 0 when every attached server is up, 5 when any is not, as doctor's
	const isAnyServerDown = servers.some(
		(server) => server.reachability.kind !== "up",
	);
	return answerOf(
		context,
		"brief",
		text,
		next,
		isAnyServerDown ? EXIT.serverUnreachable : EXIT.done,
		{
			servers: withServedFlags(servers).map((server) => ({
				...server,
				...(captures.has(server.url)
					? { capture: captures.get(server.url) }
					: {}),
			})),
			notices,
			recording: {
				...Recording.switchOf(context.records),
				...(storeIdle ? { storeIdle } : {}),
			},
		},
	);
};

/** The blocks upgrade's clear (recording-storage#1241), said by the first brief after it and never again. */
const CLEARED_SAID = "blocks_cleared_said";
function clearedOnceLine(records: InstanceContext["records"]): string[] {
	if (!records.meta.get("blocks_cleared_at") || records.meta.get(CLEARED_SAID))
		return [];
	records.meta.set(CLEARED_SAID, "1");
	return ["records cleared by the blocks upgrade (schema 8)"];
}

/** graph-bench-connect#D19: where the README says how to connect a project. */
const CONNECT_GUIDE_URL =
	"https://github.com/Ovich/graph-bench#connect-your-project";

/** Nothing attached by itself: this checkout's servers when it runs several, and any that could be its own, by name. */
async function notAttachedAnswer(
	context: InstanceContext,
	{ own, unknown, isUnread }: FoundServers,
): Promise<VerbAnswer> {
	const attach = ({ urls }: FoundServers["own"][number]) =>
		gbenchLine("attach", urls[0] ?? "");
	if (own.length)
		return answerOf(
			context,
			"brief",
			[
				own.length > 1
					? "nothing attached; several servers run from this checkout, so one is attached by name, once"
					: "nothing attached; this checkout's server does not answer yet, and is attached once it does",
				...own.map(
					({ urls, folder = "" }) =>
						`${urls[0]}  ${pathFromCaller(context, folder)}`,
				),
				...sharedFolderLines(own),
			].join("\n"),
			own.length > 1 ? own.map(attach) : ["gbench"],
			EXIT.done,
			{ servers: [], running: own },
		);
	// an app runs its graphs itself: no server is missing
	if (isUnread && !Project.isApp(context.folder))
		return answerOf(
			context,
			"brief",
			"nothing attached; this machine's process list could not be read, so a server may be running",
			// a list that can never be read here would say the same for ever
			["gbench", "gbench attach <url>"],
			EXIT.done,
			{ servers: [] },
		);
	const answer = notServedAnswer(
		context,
		await startPort(context.records.servers, context.listening?.()),
	);
	const ownerOf = ({ urls }: FoundServers["own"][number]) =>
		urls.map((url) => context.checkouts?.ownerOf(url)).find(Boolean);
	return {
		...answer,
		text: [
			answer.text,
			...unknown.map((server) => {
				const owner = ownerOf(server);
				return `${server.urls[0]} runs too, ${owner ? `attached from ${owner}` : "its folder not known: attach it only if it is this checkout's"}`;
			}),
		].join("\n"),
		next: [
			...answer.next,
			...unknown.filter((server) => !ownerOf(server)).map(attach),
		],
	};
}

const NOTHING_FOUND =
	"nothing attached; no Agent Server found for this checkout";

/** graph-bench-connect §4: nothing attached and nothing found: the project found, and how to serve it. */
function notServedAnswer(context: InstanceContext, port: number): VerbAnswer {
	const config = Project.find(context.folder);
	const several = config ? [] : Project.several(context.folder);
	if (several.length)
		return answerOf(
			context,
			"brief",
			`${NOTHING_FOUND}\nseveral servers here: ${several.join(", ")}; serve one, then attach it`,
			["gbench attach <url>"],
			EXIT.done,
			{ servers: [], langgraphConfig: null, several },
		);
	if (!config) {
		// app-project#1261: no langgraph.json is an app project; its runs come from captured calls
		const latest = context.records.runs.list({ limit: 1 })[0];
		const appLine = appProjectLine(context) as string;
		// started with the hook already: nothing to connect
		const isConnected =
			latest || Capture.hookedAppRunsIn(context.records.project);
		// a folder of recorded requests beside the app is what it is here for
		const requests = readdirSync(context.folder, { withFileTypes: true }).find(
			(each) =>
				each.isDirectory() &&
				!/^(\.|node_modules$)/.test(each.name) &&
				filesNamed([join(context.folder, each.name)])?.length,
		)?.name;
		return answerOf(
			context,
			"brief",
			isConnected ? appLine : `${appLine}\nsee: ${CONNECT_GUIDE_URL}`,
			latest
				? [`gbench show ${latest.graphId}/${latest.name}`]
				: [
						...(requests
							? [
									gbenchLine(
										"lab",
										"--from-request",
										requests,
										"--tag",
										"<tag>",
									),
								]
							: []),
						isConnected ? "gbench" : "gbench capture on",
					],
			EXIT.done,
			{ servers: [], langgraphConfig: null },
		);
	}
	// V1-7: a file that does not parse gets no start command, only doctor
	if (config.unreadable)
		return answerOf(
			context,
			"brief",
			`${NOTHING_FOUND}\n${config.configFile} ${config.unreadable}`,
			["gbench doctor"],
			EXIT.done,
			{ servers: [], langgraphConfig: config },
		);
	const install = Project.installLine(config);
	const problems = Project.problems(config);
	const lines = [
		NOTHING_FOUND,
		`project: ${config.configFile} (${config.language})`,
		`graphs: ${config.graphs.map((graph) => graph.id).join(", ") || "none"}; not served yet: ${Capture.hookedAppRunsIn(context.records.project) ? "your app is running with the hook, its own runs are kept" : "your app's own runs are kept when it is started with the hook"}; or start the server in its own terminal, the bench attaches by itself`,
		...(install ? [`first, once: ${install}`] : []),
	];
	return answerOf(
		context,
		"brief",
		lines.join("\n"),
		[
			Capture.servedRecordedLine(
				config.language,
				Project.startCommand(config, context.folder, port),
			),
			...(problems.length > 0 ? ["gbench doctor"] : []),
		],
		EXIT.done,
		{ servers: [], langgraphConfig: config },
	);
}

/**
 * `app runs captured: 3 · intake_js/r4, agent_js/r2` (L-e): the app's root runs that arrived since the last brief, named
 * up to BRIEF_APP_RUNS_NAMED; none on a first brief, which only marks.
 */
function appRunsCapturedSince(
	context: InstanceContext,
	isFirst: boolean,
): string | undefined {
	const { records } = context;
	const markKey = `${LAST_BRIEF_RUN}:${context.folder}`;
	const marked = records.meta.get(markKey);
	const { runs, mark } = records.runs.appCapturedSince(
		marked === undefined ? Number.MAX_SAFE_INTEGER : Number(marked),
	);
	records.meta.set(markKey, String(mark));
	if (isFirst || !runs.length) return undefined;
	const named = runs
		.slice(0, BRIEF_APP_RUNS_NAMED)
		.map(({ graphId, name }) => `${graphId}/${name}`);
	const more = runs.length - named.length;
	return `app runs captured: ${runs.length} · ${named.join(", ")}${more ? ` +${more} more` : ""}`;
}

/** Any thread the records know as waiting on a resume, the newest run's first (D23). */
function newestWaitingThread(
	context: InstanceContext,
): WaitingThread | undefined {
	const run = context.records.runs
		.list({ limit: BRIEF_NOTICES_MAX })
		.find((each) => each.threadStatus === "interrupted" && each.interrupt);
	return run
		? {
				graphId: run.graphId,
				threadId: run.threadId,
				kind: run.interrupt?.kind ?? "dynamic",
			}
		: undefined;
}

interface WaitingThread {
	graphId: string;
	threadId: string;
	kind: "static" | "dynamic";
}

/**
 * What happened since the last brief (D23, v1-F2): runs other clients started, and the threads interrupted since
 * that still wait now, one line each; a thread resumed since is not listed. The seq is kept in the records' meta.
 */
function noticesSinceLastBrief(context: InstanceContext): {
	notices: string[];
	waiting: WaitingThread | undefined;
	isFirst: boolean;
} {
	const { records } = context;
	// each checkout's session reads its own briefs
	const lastSeqKey = `${LAST_BRIEF_SEQ}:${context.folder}`;
	const lastSeen =
		records.meta.get(lastSeqKey) ?? records.meta.get(LAST_BRIEF_SEQ);
	const lastSeq = Number(lastSeen ?? 0);
	const notices: string[] = [];
	const listedThreads = new Set<string>();
	let waiting: WaitingThread | undefined;
	const urls = records.servers.list().map(({ url }) => url);
	const foundHere = urls.map((url) => ` from ${url}${FOUND_HERE}`);
	// T122: an attach's act row names its first graph only; the brief says them all
	const attachedWords = (text: string, url: string) => {
		const graphs = records.graphs
			.list()
			.filter((graph) => graph.url === url)
			.map(({ graphId }) => graphId)
			.sort();
		return graphs.length > 1
			? `attached ${graphs.length} graphs from ${url}${FOUND_HERE}: ${graphs.join(", ")}`
			: text;
	};
	// the newest rows: an attach of a moment ago is never behind a busy day's
	const from = Math.max(lastSeq, records.seq() - BRIEF_ROWS_MOST);
	for (const row of records.activity.since(from, BRIEF_ROWS_MOST)) {
		const at = foundHere.findIndex((end) => row.text.endsWith(end));
		if (row.act && at >= 0)
			notices.push(attachedWords(row.text, urls[at] ?? ""));
		if (
			row.kind !== "event" ||
			row.graphId === undefined ||
			row.run === undefined
		)
			continue;
		const run = records.runs.get({ graphId: row.graphId, name: row.run });
		if (!run) continue;
		if (!run.byBench && row.text.startsWith("outside run"))
			notices.push(row.text);
		const stillWaiting = run.threadStatus === "interrupted" && run.interrupt;
		if (!stillWaiting || listedThreads.has(run.threadId)) continue;
		listedThreads.add(run.threadId);
		const thread: WaitingThread = {
			graphId: run.graphId,
			threadId: run.threadId,
			kind: run.interrupt?.kind ?? "dynamic",
		};
		notices.push(
			`${run.graphId}/thread:${run.threadId} waits at ${run.interrupt?.node ?? "?"} (run ${run.graphId}/${run.name}, started by ${run.startedBy})`,
		);
		waiting ??= thread;
	}
	records.meta.set(lastSeqKey, String(records.seq()));
	const appRuns = appRunsCapturedSince(context, lastSeen === undefined);
	if (appRuns) notices.push(appRuns);
	return {
		notices: notices.slice(-BRIEF_NOTICES_MAX),
		waiting,
		isFirst: lastSeen === undefined,
	};
}
