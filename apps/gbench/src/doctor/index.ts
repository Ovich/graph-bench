// `gbench doctor` (grounding §3, §4, #D18, #D22): one line per server, the instance's port and whether it runs,
// and `next:`. Starts nothing and mints no link.
import {
	AgentServer,
	AssistantsRefused,
	type Graph,
	type ServerInfo,
	type Unreachable,
} from "@graph-bench/langgraph";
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

function nextFor(finding: ServerFinding, retry: string): string {
	switch (finding.kind) {
		case "up":
			return "gbench";
		case "needs-credentials":
		case "graphs-unreadable":
			return retry;
		case "unreachable":
			return finding.why === "refused" || finding.why === "timeout"
				? "langgraph dev"
				: retry;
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
	const retry = `gbench doctor --url ${target}`;
	const first = nextFor(finding, retry);
	return {
		servers: [finding],
		instance,
		noServerAnswered: finding.kind === "unreachable",
		next: first === "gbench" ? ["gbench"] : [first, retry],
	};
}

const whyWords: Record<Unreachable["why"], string> = {
	refused:
		"can't reach: nothing answered (the server is not started, is reloading, or one of its graphs failed to import: see its console)",
	timeout: "can't reach: no answer within the bound",
	"not-agent-server":
		"answers, but is not an Agent Server (no LangGraph version in /info)",
	unhealthy:
		"unhealthy: /ok fails (a server restarted on Windows may answer through a stale worker; restart it)",
};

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
			return `${finding.target}  ${whyWords[finding.why]}\n  tried ${finding.tried.join(", ")}`;
	}
}

export function doctorText(report: DoctorReport): string {
	const instanceLine = report.instance
		? `instance  port ${report.instance.port}  ${report.instance.running ? "running" : "not running"}`
		: "instance  none for this folder yet";
	return [
		...report.servers.map(serverLines),
		"model calls made outside LangChain can't be seen by the bench",
		instanceLine,
	].join("\n");
}
