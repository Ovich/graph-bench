// `gbench doctor` (grounding §3, §4, #D18, #D22): one line per server, the instance's port and whether it runs,
// and `next:`. Starts nothing and mints no link.
import {
	AgentServer,
	AssistantsRefused,
	type Graph,
	type ServerInfo,
	type Unreachable,
} from "@graph-bench/langgraph";

export { MalformedServerAddress } from "@graph-bench/langgraph";

import { Instance } from "../instance";

export type ServerFinding =
	| { kind: "up"; info: ServerInfo; graphs: Graph[] }
	| { kind: "needs-credentials"; info: ServerInfo }
	| { kind: "graphs-unreadable"; info: ServerInfo; status: number }
	| {
			kind: "unreachable";
			target: string;
			tried: string[];
			why: Unreachable["why"];
	  };

export interface DoctorReport {
	servers: ServerFinding[];
	instance: { port: number; running: boolean } | null;
	/** True when no server answered: exit 5 (grounding#D22). */
	noServerAnswered: boolean;
	next: string[];
}

const DEFAULT_TARGET = "2024";

async function findingFor(target: string): Promise<ServerFinding> {
	const server = await AgentServer.connect(target);
	if (!server.ok)
		return {
			kind: "unreachable",
			target,
			tried: server.tried,
			why: server.why,
		};
	try {
		return { kind: "up", info: server.info, graphs: await server.graphs() };
	} catch (error) {
		if (!(error instanceof AssistantsRefused)) throw error;
		switch (error.why) {
			case "needs-credentials":
				return { kind: "needs-credentials", info: server.info };
			case "failed":
				return {
					kind: "graphs-unreadable",
					info: server.info,
					status: error.status,
				};
		}
	}
}

export async function doctor(
	folder: string,
	opts: { url?: string },
): Promise<DoctorReport> {
	const target = opts.url ?? DEFAULT_TARGET;
	const [finding, instance] = await Promise.all([
		findingFor(target),
		Instance.read(folder),
	]);
	return {
		servers: [finding],
		instance,
		noServerAnswered: finding.kind === "unreachable",
		next:
			finding.kind === "up" ? ["gbench"] : [`gbench doctor --url ${target}`],
	};
}

const whyWords: Record<Unreachable["why"], string> = {
	refused:
		"can't reach: nothing answered (the server is not started, is reloading, or one of its graphs failed to import: see its console)",
	timeout:
		"something there accepts the connection but does not answer as an Agent Server",
	"not-agent-server":
		"answers, but is not an Agent Server (no LangGraph version in /info)",
	"scheme-mismatch":
		"can't reach on this scheme: the server answers on the other one (http or https); use that URL",
	unhealthy:
		"unhealthy: /ok fails (a server restarted on Windows may answer through a stale worker; restart it)",
};

const startHint =
	"\n  start your server in its project: langgraph dev (Python), npx @langchain/langgraph-cli dev (JS)";

function graphsLine(graphs: Graph[]): string {
	if (graphs.length === 0)
		return "  serves no graph: a graph may fail to import, see your server's console";
	return graphs
		.map(
			(graph) => `  graph ${graph.graph_id}  (assistant ${graph.assistant_id})`,
		)
		.join("\n");
}

function serverLines(finding: ServerFinding): string {
	switch (finding.kind) {
		case "up": {
			const { info } = finding;
			return `${info.url}  ${info.language} ${info.version}  up (${info.liveness} answered)\n${graphsLine(finding.graphs)}`;
		}
		case "needs-credentials":
			return `${finding.info.url}  ${finding.info.language} ${finding.info.version}  needs credentials: /assistants/search refused`;
		case "graphs-unreadable":
			return `${finding.info.url}  ${finding.info.language} ${finding.info.version}  up, but /assistants/search answered ${finding.status}`;
		case "unreachable":
			return `${finding.tried[0] ?? finding.target}  ${whyWords[finding.why]}\n  tried ${finding.tried.join(", ")}${finding.why === "refused" ? startHint : ""}`;
	}
}

export function doctorText(report: DoctorReport): string {
	const instanceLine = report.instance
		? `instance  port ${report.instance.port}  ${report.instance.running ? "running" : "not running"}`
		: "instance  none for this folder yet";
	return [...report.servers.map(serverLines), instanceLine].join("\n");
}
