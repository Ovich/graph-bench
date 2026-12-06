// field-fixes#D1, #D8, #D9: graphs of a server not up are folded and never a `next:`.
import { expect, test } from "bun:test";
import type { ServerView } from "./attached-servers";
import {
	notServedLine,
	servedGraphIds,
	withServedFlags,
} from "./brief-serving";

function server(url: string, up: boolean, graphIds: string[]): ServerView {
	return {
		url,
		language: "js",
		reachability: up
			? { kind: "up", answeredAt: 1 }
			: { kind: "cant-reach", lastAnswerAt: 1 },
		graphs: graphIds.map((graphId) => ({
			graphId,
			url: `${url}/${graphId}`,
			language: "js",
			state: up ? "up" : "cant-reach",
		})),
		alsoServes: [],
	} as ServerView;
}

const stale = server("http://[::1]:2024", false, ["research_js", "agent_js"]);
const live = server("http://127.0.0.1:2030", true, ["application"]);

test("a server not up folds into one line, its graphs sorted", () => {
	expect(notServedLine(stale)).toBe(
		"not served now: agent_js, research_js (http://[::1]:2024)",
	);
});

test("next names a served graph, never a folded one, even when it sorts first", () => {
	expect(servedGraphIds([stale, live])).toEqual(["application"]);
	expect(servedGraphIds([stale])).toEqual([]);
});

test("--json keeps folded graphs, served: false", () => {
	const flags = withServedFlags([live, stale]).flatMap((each) =>
		each.graphs.map((graph) => [graph.graphId, graph.served]),
	);
	expect(flags).toEqual([
		["application", true],
		["research_js", false],
		["agent_js", false],
	]);
});

// field-fixes-2#D1: a still-answering server that no longer lists a graph
const relisted = {
	...live,
	graphs: [
		...live.graphs,
		{ ...live.graphs[0], graphId: "review_js", state: "gone" },
		{ ...live.graphs[0], graphId: "research_js", state: "gone" },
	],
} as ServerView;

test("graphs an up server no longer lists fold into not served now, never next, served: false", () => {
	expect(notServedLine(relisted)).toBe(
		"not served now: research_js, review_js (http://127.0.0.1:2030)",
	);
	expect(notServedLine(live)).toBeUndefined();
	expect(servedGraphIds([relisted])).toEqual(["application"]);
	expect(
		withServedFlags([relisted])[0]?.graphs.map((graph) => graph.served),
	).toEqual([true, false, false]);
});
