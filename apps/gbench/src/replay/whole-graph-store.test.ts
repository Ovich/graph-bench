// T111 A1: a whole graph's replay reads its store against the case's seed, `{configurable.run_id}` filled with the run id
// its server's stream named, `{configurable.thread_id}` with its new thread.
import { expect, test } from "bun:test";
import type { StoreLine } from "@graph-bench/contracts";
import type { CaseRecord } from "../records";
import { Replay, type ReplayTarget } from ".";

test("a whole graph's replay starts on the state the runs before it left, written as the node that wrote it, else as one the version has", async () => {
	const sent: { path: string; body: unknown }[] = [];
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(request) {
			const path = new URL(request.url).pathname;
			if (request.method === "POST")
				sent.push({ path, body: await request.json() });
			if (path === "/threads") return Response.json({ thread_id: "t-new" });
			if (path.endsWith("/state")) return Response.json({ values: {} });
			return new Response(
				`event: metadata\ndata: ${JSON.stringify({ run_id: "run-1" })}\n\n`,
				{ headers: { "content-type": "text/event-stream" } },
			);
		},
	});
	const url = `http://127.0.0.1:${server.port}`;
	const values = { messages: ["my name is Anna"] };
	const replayedOn = async (steps: string[]) => {
		sent.length = 0;
		await Replay.replayOnce(
			{
				version: { name: "v2" },
				served: { url, port: server.port, pid: process.pid },
				connection: { url, headers: {} },
				assistantId: "a",
				steps,
			} as unknown as ReplayTarget,
			{
				name: "second",
				graph: "agent",
				node: "agent",
				input: { messages: ["what is my name"] },
				seed: { namespaces: [], items: [] },
				threadBefore: { values, asNode: "answer" },
			} as unknown as CaseRecord,
			{ id: "exp:1/second/v2/1", priceOf: () => 0 },
		);
		return sent;
	};
	try {
		const [, entry, before, run] = await replayedOn(["plan", "answer"]);
		expect(entry?.body).toMatchObject({ values: {}, as_node: "__start__" });
		expect(before?.body).toMatchObject({ values, as_node: "answer" });
		expect(run?.body).toMatchObject({
			input: { messages: ["what is my name"] },
		});
		const [, , renamed] = await replayedOn(["plan", "reply"]);
		expect(renamed?.body).toMatchObject({ values, as_node: "plan" });
	} finally {
		server.stop(true);
	}
});

test("T111 A1: the store view fills the seed's run_id with the replay's own run, as its server named it", async () => {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/threads") return Response.json({ thread_id: "t-new" });
			if (path.endsWith("/state"))
				return Response.json({ values: { done: true } });
			if (path.endsWith("/runs/stream"))
				return new Response(
					`event: metadata\ndata: ${JSON.stringify({ run_id: "run-77" })}\n\n`,
					{ headers: { "content-type": "text/event-stream" } },
				);
			return new Response("no", { status: 404 });
		},
	});
	try {
		const url = `http://127.0.0.1:${server.port}`;
		const target = {
			version: { name: "v2" },
			served: { url, port: server.port, pid: process.pid },
			connection: { url, headers: {} },
			assistantId: "a",
			steps: [],
		} as unknown as ReplayTarget;
		const scratch = ["scratch", "{configurable.run_id}"];
		const found = {
			name: "r1",
			graph: "intake",
			node: "intake",
			input: {},
			seed: {
				namespaces: [scratch],
				items: [{ namespace: scratch, key: "draft", value: 1 }],
			},
		} as unknown as CaseRecord;
		const wrote: StoreLine = {
			type: "store",
			t: 0,
			pid: 0,
			entry: "e",
			node: "n",
			step: 1,
			seq: 1,
			op: "put",
			namespace: ["scratch", "run-77"],
			key: "draft",
			value: 2,
		};
		const sample = await Replay.replayOnce(target, found, {
			id: "exp:1/r1/v2/1",
			priceOf: () => 0,
			storeOf: () => [wrote],
		});
		// the seed's draft under the replay's own run: an edit, never a new item beside an untouched one
		expect(sample.store?.changes).toEqual([
			expect.objectContaining({ change: "edit", before: 1, after: 2 }),
		]);
	} finally {
		server.stop(true);
	}
});
