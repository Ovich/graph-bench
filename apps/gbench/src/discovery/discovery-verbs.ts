// The `attach` and `brief` verbs' handlers (plan §4, D1, D13, D23, D40): text, `next:` and exit, rendered here.
import type { ExitCode, VerbAnswer, VerbRequest } from "@graph-bench/contracts";
import type { InstanceContext, VerbHandler } from "../instance/verb-routes";
import {
	type AttachedServers,
	type AttachOutcome,
	openDiscovery,
	type ServerView,
} from "./attached-servers";
import {
	AUTH_ENV,
	BRIEF_NOTICES_MAX,
	DEFAULT_SERVER,
	LAST_BRIEF_SEQ,
} from "./consts";
import { unreachableWords } from "./unreachable-words";

/** D13: the variable set in the shell that starts the bench, then the bench restarted (R9). */
const credentialsNext = [
	`set ${AUTH_ENV} in this shell, then: gbench --stop`,
	"gbench",
];

function answerOf(
	context: InstanceContext,
	kind: string,
	text: string,
	next: string[],
	exit: ExitCode,
	data: unknown,
): VerbAnswer {
	return {
		kind,
		address: `gbench://${context.records.project.name}`,
		data,
		truncated: false,
		next,
		text,
		exit,
	};
}

function discoveryOf(context: InstanceContext): AttachedServers {
	return openDiscovery(context.records, context);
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
): VerbAnswer {
	switch (outcome.kind) {
		case "unreachable":
			return answerOf(
				context,
				"attach",
				`${outcome.tried[0] ?? address}  ${unreachableWords[outcome.why]}\n  tried ${outcome.tried.join(", ")}`,
				[`gbench doctor --url ${address}`],
				5,
				outcome,
			);
		case "needs-credentials":
			return answerOf(
				context,
				"attach",
				`${outcome.server.url}  ${outcome.server.language}  needs credentials: recorded with no graphs; set ${AUTH_ENV} and restart the bench`,
				credentialsNext,
				5,
				outcome,
			);
		case "graphs-unreadable":
			return answerOf(
				context,
				"attach",
				`${outcome.server.url}  up, but /assistants/search answered ${outcome.status}`,
				[`gbench doctor --url ${outcome.server.url}`],
				5,
				outcome,
			);
		case "unknown-graph":
			return answerOf(
				context,
				"attach",
				`${address} does not serve ${outcome.graphId}`,
				[`gbench doctor --url ${address}`],
				2,
				outcome,
			);
		case "attached": {
			const url = outcome.server.url;
			const lines = [
				`attached ${outcome.attached.length} graph${outcome.attached.length === 1 ? "" : "s"} from ${url} (${outcome.server.language})`,
				...outcome.attached.map((graph) => `  ${graph.graphId}  ${graph.url}`),
				...outcome.refused.map(
					(graph) =>
						`${graph.graphId}: not attached, already attached from ${graph.attachedFrom}`,
				),
			];
			const first = firstGraphId(outcome);
			const next = [
				...outcome.refused.map(
					(graph) => `gbench attach ${graph.graphId} ${url}`,
				),
				...(first
					? [`gbench run ${first} --input '@example'`, "gbench doctor"]
					: []),
			];
			return answerOf(
				context,
				"attach",
				lines.join("\n"),
				next,
				first ? 0 : 2,
				outcome,
			);
		}
	}
}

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
			2,
			{ refused: "no address" },
		);
	const discovery = discoveryOf(context);
	const outcome =
		second === undefined
			? await discovery.attach(first)
			: await discovery.repoint(first, second);
	return attachAnswer(context, second ?? first, outcome);
};

function stateWords(server: ServerView): string {
	switch (server.reachability.kind) {
		case "up":
			return "up";
		case "reloading":
			return "reloading";
		case "cant-reach":
			return `can't reach ${server.url}: stopped, moved, or (JS) one graph failed to import; see its console`;
		case "unhealthy":
			return unreachableWords.unhealthy;
		case "needs-credentials":
			return `needs credentials: set ${AUTH_ENV}, then gbench --stop and gbench`;
	}
}

function fixesOf(server: ServerView): string[] {
	switch (server.reachability.kind) {
		case "up":
		case "reloading":
			return [];
		case "needs-credentials":
			return credentialsNext;
		case "cant-reach":
			// D12, D15: the re-attach as a runnable line, the moved server as a hint (R7)
			return server.graphs[0]
				? [
						`gbench attach ${server.graphs[0].graphId} ${server.url}`,
						"if your server moved: the same with its new URL",
					]
				: [`gbench doctor --url ${server.url}`];
		case "unhealthy":
			// a restart is the fix; the bench sees it come back by itself (R6)
			return [
				`restart your server at ${server.url} in its project, then: gbench`,
			];
	}
}

function briefText(servers: ServerView[]): string {
	return servers
		.flatMap((server) => [
			`${server.url}  ${server.language}  ${stateWords(server)}`,
			...server.graphs.map(
				(graph) =>
					`  ${graph.graphId}${graph.state === "gone" ? `  not served by ${server.url} any more` : ""}`,
			),
			...server.alsoServes.map(
				(graph) =>
					`  also serves ${graph.graphId} (attached from ${graph.attachedFrom})`,
			),
		])
		.join("\n");
}

/** The bare `gbench [<url>]` (D23): attach the URL if given, else try the known servers, `localhost:2024` while none; then brief. */
export const briefVerb: VerbHandler = async (context, request) => {
	const discovery = discoveryOf(context);
	const url = request.args[0];
	if (url !== undefined) {
		const attached = attachAnswer(context, url, await discovery.attach(url));
		if (attached.exit !== 0) return attached;
	} else if (discovery.isEmpty()) {
		const tried = await discovery.attach(DEFAULT_SERVER);
		if (tried.kind !== "attached")
			return answerOf(
				context,
				"brief",
				`nothing attached; no Agent Server at ${DEFAULT_SERVER}`,
				["gbench doctor"],
				0,
				{ servers: [] },
			);
	}
	// the states are the watch's own (R4): the brief checks nothing itself
	const servers = discovery.view();
	const fixes = servers.map(fixesOf).find((lines) => lines.length > 0);
	const firstGraph = servers
		.flatMap((server) => server.graphs.map((graph) => graph.graphId))
		.sort()[0];
	const next = fixes
		? fixes
		: firstGraph
			? [`gbench run ${firstGraph} --input '@example'`]
			: [];
	const notices = noticesSinceLastBrief(context);
	const text = [
		briefText(servers),
		...(notices.length
			? ["since the last brief:", ...notices.map((line) => `  ${line}`)]
			: []),
	].join("\n");
	return answerOf(context, "brief", text, next, 0, { servers, notices });
};

/** Outside runs and interrupts since the last brief, the seq kept in the records' meta (D23). */
function noticesSinceLastBrief(context: InstanceContext): string[] {
	const lastSeq = Number(context.records.meta.get(LAST_BRIEF_SEQ) ?? 0);
	const notices = context.records.activity
		.since(lastSeq, BRIEF_NOTICES_MAX)
		.filter(
			(row) =>
				row.kind === "event" &&
				row.run !== undefined &&
				(!row.act || row.text.includes("interrupted")),
		)
		.map((row) => row.text);
	context.records.meta.set(LAST_BRIEF_SEQ, String(context.records.seq()));
	return notices;
}
