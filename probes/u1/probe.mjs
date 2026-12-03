// U1: the cache split (cache read, 5 min and 1 h writes) as the run's stream and the thread's state report it, for a
// streamed Python call that writes the cache (and the same call unstreamed, for contrast). The py server serves
// probes/u1/served-graph (the py-graph example's environment): `streamed` and `unstreamed`, one Haiku call each whose
// system prompt carries a 1 h and a 5 min cache marker. Mode `stub`: the Anthropic stub answers (free). Mode `real`:
// the stub forwards to the real API (2 Haiku calls); the key comes from this process's environment, never a file.
// Writes captures/<mode>/<graph>.stream.jsonl, <graph>.state.json and summary.json.
// usage: bun probes/u1/probe.mjs <stub|real>
import { readFileSync, writeFileSync } from "node:fs";
import { getJson, postJson, startServer, startStub, stopAll, streamRun } from "../lib/served-graph-stack.mjs";

const STUB = 4101;
const mode = process.argv[2] ?? "stub";
const realKey = mode === "real" ? process.env.ANTHROPIC_API_KEY : undefined;
if (mode === "real" && !realKey) throw new Error("mode real needs ANTHROPIC_API_KEY in this process's environment");
const dir = `${import.meta.dir}/captures/${mode}`;
const INPUT = { messages: [{ role: "user", content: "Which lamp was cleaned first? One short sentence." }] };

/** The usage an AI message carries: LangChain's usage_metadata and the provider's own usage in response_metadata. */
const usageOf = (message) => ({
	usage_metadata: message?.usage_metadata ?? null,
	response_metadata_usage: message?.response_metadata?.usage ?? null,
	id: message?.id ?? null,
});

const lastAiOf = (messages = []) => [...messages].reverse().find((m) => m.type === "ai" || m.type === "AIMessageChunk");

const summary = { mode, graphs: {} };
try {
	await startStub(STUB, dir, { forward: mode === "real" });
	const server = await startServer("py", 2025, { projectDir: `${import.meta.dir}/served-graph`, stubPort: STUB, realKey, log: `${dir}/server.log` });
	for (const graph of ["streamed", "unstreamed"]) {
		const thread = await postJson(`${server.url}/threads`, {});
		const events = await streamRun(`${server.url}/threads/${thread.thread_id}/runs/stream`, { assistant_id: graph, input: INPUT, stream_mode: ["events", "messages-tuple", "values"] });
		writeFileSync(`${dir}/${graph}.stream.jsonl`, events.map((e) => JSON.stringify(e)).join("\n") + "\n");
		const state = await getJson(`${server.url}/threads/${thread.thread_id}/state`);
		writeFileSync(`${dir}/${graph}.state.json`, JSON.stringify(state.body, null, 2));
		const modelEnd = events.find((e) => e.event === "events" && e.data?.event === "on_chat_model_end");
		const tupleChunks = events.filter((e) => e.event === "messages").map((e) => e.data?.[0]);
		const lastValues = events.filter((e) => e.event === "values").at(-1)?.data;
		summary.graphs[graph] = {
			eventsOnChatModelEnd: usageOf(modelEnd?.data?.data?.output),
			messagesTupleChunksWithUsage: tupleChunks.filter((chunk) => chunk?.usage_metadata).map(usageOf),
			lastValues: usageOf(lastAiOf(lastValues?.messages)),
			threadState: usageOf(lastAiOf(state.body?.values?.messages)),
		};
	}
	summary.wire = readFileSync(`${dir}/calls.jsonl`, "utf8")
		.split("\n")
		.filter(Boolean)
		.map((line) => JSON.parse(line))
		.map((call) => ({ stream: call.request.stream, markers: call.request.markers, status: call.status ?? 200, usage: call.usage ?? null }));
} finally {
	stopAll();
}
writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 1));
process.exit(0); // an open socket to a stopped server would otherwise keep the probe alive
