// U20: the `events` stream mode on a run the bench starts: per model call, what it gives (the input messages, the
// invocation params, the output, usage with the cache split, start and end, the node and namespace), and whether it is
// enough to rebuild the call's request for a call lab. Targets: the js-graph example (`agent`: a model call with a
// tool) and this folder's Python graph (`probe_graph`: a temperature call kept out of state, a subgraph whose call
// thinks and binds a tool). Mode `stub`: the Anthropic stub answers (free). Mode `real`: the stub forwards to the
// real API (about 5 Haiku calls); the key comes from this process's environment, never a file.
// Writes captures/<mode>/<target>.events.jsonl (every SSE event) and captures/<mode>/summary.json.
// usage: bun probes/u20/probe.mjs <stub|real> [js|py]...
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { postJson, startServer, startStub, stopAll, streamRun } from "../lib/served-graph-stack.mjs";

const STUB = 4120;
const TARGETS = {
	js: { language: "js", port: 2024, assistant: "agent" },
	py: { language: "py", port: 2025, assistant: "probe_graph", projectDir: `${import.meta.dir}/served-graph` },
};
const INPUT = { messages: [{ role: "user", content: "Count the words in 'quiet lighthouses guard the bay' with the tool, then answer in one sentence." }] };

const [mode = "stub", ...only] = process.argv.slice(2);
const realKey = mode === "real" ? process.env.ANTHROPIC_API_KEY : undefined;
if (mode === "real" && !realKey) throw new Error("mode real needs ANTHROPIC_API_KEY in this process's environment");
const dir = `${import.meta.dir}/captures/${mode}`;
mkdirSync(dir, { recursive: true });

/** One row per model call, from its on_chat_model_start and on_chat_model_end events. */
function modelCallsOf(events) {
	const calls = new Map();
	for (const { t, data } of events.filter((e) => e.event === "events" || e.event?.startsWith("events|"))) {
		if (!data?.event?.startsWith("on_chat_model")) continue;
		const call = calls.get(data.run_id) ?? { run_id: data.run_id, streamedChunks: 0 };
		if (data.event === "on_chat_model_start") {
			Object.assign(call, { startT: t, name: data.name, metadata: data.metadata, tags: data.tags, parent_ids: data.parent_ids, inputKeys: Object.keys(data.data ?? {}), input: data.data?.input });
		}
		if (data.event === "on_chat_model_stream") call.streamedChunks += 1;
		if (data.event === "on_chat_model_end") {
			const output = data.data?.output;
			Object.assign(call, { endT: t, outputKeys: Object.keys(output ?? {}), usage_metadata: output?.usage_metadata ?? output?.kwargs?.usage_metadata ?? null, response_metadata: output?.response_metadata ?? output?.kwargs?.response_metadata ?? null, outputId: output?.id ?? output?.kwargs?.id ?? null, tool_calls: output?.tool_calls ?? output?.kwargs?.tool_calls ?? null, outputContent: output?.content ?? output?.kwargs?.content ?? null });
		}
		calls.set(data.run_id, call);
	}
	return [...calls.values()];
}

// a run of some targets keeps what an earlier run wrote for the others
const summary = existsSync(`${dir}/summary.json`) ? JSON.parse(readFileSync(`${dir}/summary.json`, "utf8")) : { mode, targets: {} };
try {
	await startStub(STUB, dir, { forward: mode === "real" });
	for (const [target, { language, port, assistant, projectDir }] of Object.entries(TARGETS).filter(([t]) => !only.length || only.includes(t))) {
		const server = await startServer(language, port, { projectDir, stubPort: STUB, realKey, log: `${dir}/${target}-server.log` });
		try {
			const thread = await postJson(`${server.url}/threads`, {});
			const events = await streamRun(`${server.url}/threads/${thread.thread_id}/runs/stream`, { assistant_id: assistant, input: INPUT, stream_mode: ["events", "values"], stream_subgraphs: true });
			writeFileSync(`${dir}/${target}.events.jsonl`, events.map((e) => JSON.stringify(e)).join("\n") + "\n");
			const calls = modelCallsOf(events);
			summary.targets[target] = {
				eventNames: [...new Set(events.map((e) => e.event))],
				modelCalls: calls.map((call) => ({
					node: call.metadata?.langgraph_node,
					checkpoint_ns: call.metadata?.langgraph_checkpoint_ns,
					eventName: call.name,
					metadataKeys: Object.keys(call.metadata ?? {}).sort(),
					ls: Object.fromEntries(Object.entries(call.metadata ?? {}).filter(([k]) => k.startsWith("ls_"))),
					inputKeys: call.inputKeys,
					inputMessageCount: Array.isArray(call.input?.messages?.[0]) ? call.input.messages[0].length : call.input?.messages?.length,
					startT: call.startT,
					endT: call.endT,
					streamedChunks: call.streamedChunks,
					outputKeys: call.outputKeys,
					usage_metadata: call.usage_metadata,
					response_metadata: call.response_metadata,
					outputId: call.outputId,
					toolCalls: call.tool_calls?.map((c) => c.name) ?? null,
				})),
			};
		} finally {
			server.stop();
		}
	}
	summary.wire = [...(only.length ? (summary.wire ?? []) : []), ...readFileSync(`${dir}/calls.jsonl`, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)).map((call) => ({ path: call.path, request: call.request, status: call.status ?? 200, usage: call.usage ?? null }))];
} finally {
	stopAll();
}
writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 1).slice(0, 6000));
process.exit(0); // an open socket to a stopped server would otherwise keep the probe alive
