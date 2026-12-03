// U21: runs the bench did not start. Another client (this script, standing in for the developer's app) starts a run
// on a thread asking only for `values`; the bench, given the thread and run ids, then tries to follow it while it runs:
// the run's join stream (with and without asking for `events`), the thread-level streams (classic
// GET /threads/<id>/stream and the newer POST /threads/<id>/stream/events of #1111), and after the run, the thread's
// state and history. Reads which model calls each shows, with which usage, and which call stays invisible (the py
// graph's `plan` keeps only its text). The stub answers slowly (STUB_FIRST_MS) so the run is still going when the bench
// joins. Targets: js-graph (`agent`) and u20's Python graph (`probe_graph`). Free: stub only.
// usage: bun probes/u21/probe.mjs [js|py]...
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { getJson, postJson, readSse, startServer, startStub, stopAll, wait } from "../lib/served-graph-stack.mjs";

const STUB = 4130;
const JOIN_AFTER_MS = 400;
const TARGETS = {
	js: { language: "js", port: 2024, assistant: "agent" },
	py: { language: "py", port: 2025, assistant: "probe_graph", projectDir: `${import.meta.dir}/../u20/served-graph` },
};
const INPUT = { messages: [{ role: "user", content: "Count the words in 'quiet lighthouses guard the bay'." }] };
const dir = `${import.meta.dir}/captures`;
mkdirSync(dir, { recursive: true });

/** Opens a stream and reads it until it ends or `limitMs`; returns the events, or the refusal. */
async function follow(url, init = {}, limitMs = 30_000) {
	try {
		const startedAt = Date.now();
		const response = await fetch(url, init);
		if (!response.ok) return { status: response.status, refusal: (await response.text()).slice(0, 300) };
		return { status: response.status, events: await readSse(response, startedAt, limitMs) };
	} catch (error) {
		return { error: String(error).slice(0, 200) };
	}
}

const modelCallsIn = (events = []) => {
	const ends = events.filter((e) => e.data?.event === "on_chat_model_end" || e.event === "events" && e.data?.event === "on_chat_model_end");
	return ends.map((e) => ({ node: e.data.metadata?.langgraph_node, usage: e.data.data?.output?.usage_metadata ?? null }));
};
const outlineOf = (followed) => followed.events
	? { status: followed.status, eventNames: [...new Set(followed.events.map((e) => e.event))], count: followed.events.length, modelCalls: modelCallsIn(followed.events) }
	: followed;
const aiMessagesOf = (messages = []) => messages.filter((m) => m.type === "ai").map((m) => ({ id: m.id, model: m.response_metadata?.model_name ?? m.response_metadata?.model ?? null, usage_metadata: m.usage_metadata ?? null, response_metadata_keys: Object.keys(m.response_metadata ?? {}) }));

// a run of some targets keeps what an earlier run wrote for the others
const summary = existsSync(`${dir}/summary.json`) ? JSON.parse(readFileSync(`${dir}/summary.json`, "utf8")) : {};
try {
	await startStub(STUB, dir, { env: { STUB_FIRST_MS: "1500", STUB_TOKEN_MS: "150" } });
	for (const [target, { language, port, assistant, projectDir }] of Object.entries(TARGETS).filter(([t]) => process.argv.length < 3 || process.argv.slice(2).includes(t))) {
		const server = await startServer(language, port, { projectDir, stubPort: STUB, log: `${dir}/${target}-server.log` });
		try {
			const ways = {};
			const startOne = async () => {
				const thread = await postJson(`${server.url}/threads`, {});
				const run = await postJson(`${server.url}/threads/${thread.thread_id}/runs`, { assistant_id: assistant, input: INPUT, stream_mode: ["values"] });
				await wait(JOIN_AFTER_MS);
				return { threadId: thread.thread_id, runId: run.run_id };
			};
			// each way of following gets a run of its own, joined JOIN_AFTER_MS after it started
			let ids = await startOne();
			ways.joinStream = await follow(`${server.url}/threads/${ids.threadId}/runs/${ids.runId}/stream`);
			ids = await startOne();
			ways.joinStreamAskingEvents = await follow(`${server.url}/threads/${ids.threadId}/runs/${ids.runId}/stream?stream_mode=events`);
			ids = await startOne();
			ways.threadStreamAskingEvents = await follow(`${server.url}/threads/${ids.threadId}/stream?stream_mode=events`, {}, 8000);
			ids = await startOne();
			ways.threadStreamRunModes = await follow(`${server.url}/threads/${ids.threadId}/stream?stream_mode=run_modes&stream_mode=lifecycle`, {}, 8000);
			ids = await startOne();
			ways.threadEventsProtocol = await follow(`${server.url}/threads/${ids.threadId}/stream/events`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ channels: ["lifecycle", "messages", "tools", "values", "updates"] }) }, 8000);
			await wait(6000); // let the last run end
			for (const [way, followed] of Object.entries(ways)) {
				if (followed.events) writeFileSync(`${dir}/${target}.${way}.jsonl`, followed.events.map((e) => JSON.stringify(e)).join("\n") + "\n");
			}
			const state = await getJson(`${server.url}/threads/${ids.threadId}/state`);
			const history = await postJson(`${server.url}/threads/${ids.threadId}/history`, { limit: 50 });
			writeFileSync(`${dir}/${target}.state.json`, JSON.stringify(state.body, null, 2));
			writeFileSync(`${dir}/${target}.history.json`, JSON.stringify(history, null, 2));
			summary[target] = {
				ways: Object.fromEntries(Object.entries(ways).map(([way, followed]) => [way, outlineOf(followed)])),
				stateAiMessages: aiMessagesOf(state.body?.values?.messages),
				stateOtherKeys: Object.keys(state.body?.values ?? {}).filter((k) => k !== "messages"),
				historyCheckpoints: history.length,
				historyAiMessageIds: [...new Set(history.flatMap((h) => aiMessagesOf(h.values?.messages).map((m) => m.id)))],
				historyWritesSeen: history.map((h) => Object.keys(h.metadata?.writes ?? {})).flat(),
				stubCalls: readFileSync(`${dir}/calls.jsonl`, "utf8").split("\n").filter(Boolean).length,
			};
		} finally {
			server.stop();
		}
	}
} finally {
	stopAll();
}
writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 1));
process.exit(0); // an open socket to a stopped server would otherwise keep the probe alive
