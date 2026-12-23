// doctor's own check of one server (D40): what answered at an address and on which loopback host, in the records'
// vocabulary; and a recorded server that answers on another host (field-019#D15). No line is written here.
import {
	AgentServer,
	AssistantsRefused,
	type Graph,
	type ServerInfo,
	type Unreachable,
} from "@graph-bench/langgraph";
import { DOCTOR_CONNECT_TIMEOUT_MS } from "./consts";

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

/** The recorded URL is silent and another loopback host answers it (field-019#D15, US9). */
export interface MovedServer {
	recorded: string;
	answering: string;
	graphIds: string[];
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

export async function findingFor(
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
export const addressOf = (finding: ServerFinding): string =>
	"info" in finding ? finding.info.url : (finding.tried[0] ?? finding.asked);

/** doctor's own word for a finding, in the records' vocabulary, to compare with the instance's. */
export function stateOf(finding: ServerFinding): string {
	switch (finding.kind) {
		case "up":
			return "up";
		case "graphs-unreadable":
			return "unhealthy";
		case "needs-credentials":
			return "needs-credentials";
		case "unreachable":
			return finding.why === "unhealthy" || finding.why === "not-agent-server"
				? finding.why
				: "cant-reach";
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
): Promise<MovedServer | undefined> {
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
