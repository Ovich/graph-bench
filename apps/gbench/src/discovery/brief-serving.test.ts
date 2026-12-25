// field-fixes#D1, #D8, #D9: graphs of a server not up are folded and never a `next:`.
import { expect, test } from "bun:test";
import { localTimeText } from "../lib/local-time";
import type { ServerView } from "./attached-servers";
import {
	alsoServesLine,
	heldByWords,
	lastSeenLine,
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

test("IS-3: a server down calls no graph not served: it says what it served when last seen, and when", () => {
	expect(notServedLine(stale)).toBeUndefined();
	expect(lastSeenLine(stale)).toBe(
		`last seen serving 2 graphs (${localTimeText(new Date(1).toISOString())})`,
	);
	// a server this bench never saw answer (records from an earlier one): no time it could not know
	const neverSeen = {
		...stale,
		reachability: { kind: "cant-reach", lastAnswerAt: 0 },
	} as ServerView;
	expect(lastSeenLine(neverSeen)).toBe("last seen serving 2 graphs");
	// a graph already gone from it when it was last seen is not counted
	const withGone = {
		...stale,
		graphs: [
			...stale.graphs,
			{ ...stale.graphs[0], graphId: "old_js", state: "gone" },
		],
	} as ServerView;
	expect(lastSeenLine(withGone)).toStartWith("last seen serving 2 graphs");
	expect(lastSeenLine(live)).toBeUndefined();
	expect(withServedFlags([stale])[0]?.lastSeenAt).toBe(
		new Date(1).toISOString(),
	);
	expect(withServedFlags([live])[0]?.lastSeenAt).toBeUndefined();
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

test("V1-26: a graph the app's runs hold is said so, with how to attach it from the server; never `attached from app:`", () => {
	expect(
		alsoServesLine(
			{ graphId: "intake_js", attachedFrom: "app:" },
			"http://127.0.0.1:2024",
		),
	).toBe(
		"also serves intake_js (held by your app's runs; to attach it from this server: gbench detach intake_js, then gbench attach intake_js http://127.0.0.1:2024)",
	);
	expect(
		alsoServesLine(
			{ graphId: "agent", attachedFrom: "http://localhost:2025" },
			"http://127.0.0.1:2024",
		),
	).toBe("also serves agent (attached from http://localhost:2025)");
	expect(heldByWords("app:")).toBe("held by your app's runs");
});

test("D4-8: last seen today says the time alone, as every other time of the day; an older day says its date", () => {
	const today = new Date();
	today.setHours(8, 23, 0, 0);
	const seenToday = {
		...stale,
		reachability: { kind: "cant-reach", lastAnswerAt: today.getTime() },
	} as ServerView;
	expect(lastSeenLine(seenToday, today.getTime() + 60_000)).toBe(
		"last seen serving 2 graphs (08:23)",
	);
	const dayBefore = today.getTime() + 24 * 60 * 60_000;
	expect(lastSeenLine(seenToday, dayBefore)).toBe(
		`last seen serving 2 graphs (${localTimeText(today.toISOString())})`,
	);
});
