// T139: a replay runs under the recursion limit its run was recorded with; one that reaches the limit says so, the limit
// named, with the fill: line that raises it.
import { expect, test } from "bun:test";
import type { CaseRecord } from "../records";
import { Replay, type ReplayTarget } from ".";
import { recursionWords } from "./replay-once";

function serverAnswering(stream: string, { staysOpen = false } = {}) {
	const bodies: unknown[] = [];
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/threads") return Response.json({ thread_id: "t-new" });
			if (path.endsWith("/state"))
				return Response.json({ values: { done: true } });
			if (path.endsWith("/runs/stream")) {
				bodies.push(await request.json());
				const open = new ReadableStream({
					start: (sent) => sent.enqueue(new TextEncoder().encode(stream)),
				});
				return new Response(staysOpen ? open : stream, {
					headers: { "content-type": "text/event-stream" },
				});
			}
			return new Response("no", { status: 404 });
		},
	});
	const url = `http://127.0.0.1:${server.port}`;
	const target = {
		version: { name: "v1" },
		served: { url, port: server.port, pid: process.pid },
		connection: { url, headers: {} },
		assistantId: "a",
		steps: [],
	} as unknown as ReplayTarget;
	return { server, target, bodies };
}

const found = {
	name: "r1",
	graph: "draft",
	node: "draft",
	input: { sections: 12 },
	configurable: {},
	seed: { namespaces: [], items: [] },
	recursionLimit: 60,
} as unknown as CaseRecord;

test("a replay past the minutes its project gives is ended, and says which setting gives it longer", async () => {
	const { server, target } = serverAnswering(
		`event: metadata\ndata: ${JSON.stringify({ run_id: "run-1" })}\n\n`,
		{ staysOpen: true },
	);
	try {
		await expect(
			Replay.replayOnce(target, found, {
				id: "exp:1/r1/v1/1",
				minutesAtMost: 0.005,
				priceOf: () => 0,
			}),
		).rejects.toThrow('"minutes at most"');
	} finally {
		server.stop(true);
	}
});

test("T139: a whole graph's replay sends the recursion limit its case was recorded with", async () => {
	const { server, target, bodies } = serverAnswering(
		`event: metadata\ndata: ${JSON.stringify({ run_id: "run-1" })}\n\n`,
	);
	try {
		await Replay.replayOnce(target, found, {
			id: "exp:1/r1/v1/1",
			priceOf: () => 0,
		});
		expect(bodies[0]).toMatchObject({
			config: { recursion_limit: 60 },
			// S20.2: given up, it spends nothing more on a server that stays up
			on_disconnect: "cancel",
		});
	} finally {
		server.stop(true);
	}
});

test("T139: a replay that reaches the recursion limit says so, names the limit used, and the fill: line", () => {
	const error =
		"GraphRecursionError: Recursion limit of 25 reached without hitting a stop condition.";
	expect(recursionWords(error, undefined)).toBe(
		"the replay reached its recursion limit, LangGraph's default 25: the recorded run gave none (see the skill's replayable-graphs.md)\nfill: recursionLimit in the config your app invokes the graph with, then record its runs again",
	);
	expect(recursionWords(error, 60)).toBe(
		"the replay reached its recursion limit, 60, the recorded run's (see the skill's replayable-graphs.md)\nfill: recursionLimit in the config your app invokes the graph with, then record its runs again",
	);
	expect(recursionWords("TypeError: x", 60)).toBeUndefined();
});
