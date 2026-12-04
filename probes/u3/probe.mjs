// U3: stateless runs (POST /runs/stream and /runs/wait, no thread): what the server's API and streams show of them.
// Per server (js-graph, py-graph examples; the stub answers slowly so the run can be looked at while it runs): a
// stateless streamed run, read whole; while it runs, the threads search and the run's own GET; after it, the same.
// Then a stateless /runs/wait. Free: stub only. usage: bun probes/u3/probe.mjs [js|py]...
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { MESSAGE_INPUT, getJson, postJson, readSse, startServer, startStub, stopAll, wait } from "../lib/served-graph-stack.mjs";

const STUB = 4103;
const LOOK_AFTER_MS = 600;
const TARGETS = { js: 2024, py: 2025 };
const dir = `${import.meta.dir}/captures`;
mkdirSync(dir, { recursive: true });

const threadsSeen = async (url) => (await postJson(`${url}/threads/search`, { limit: 100 })).map((t) => ({ thread_id: t.thread_id, status: t.status, metadata: t.metadata }));

// a run of some targets keeps what an earlier run wrote for the others
const summary = existsSync(`${dir}/summary.json`) ? JSON.parse(readFileSync(`${dir}/summary.json`, "utf8")) : {};
try {
	await startStub(STUB, dir, { env: { STUB_FIRST_MS: "1500", STUB_TOKEN_MS: "100" } });
	for (const [language, port] of Object.entries(TARGETS).filter(([t]) => process.argv.length < 3 || process.argv.slice(2).includes(t))) {
		const server = await startServer(language, port, { stubPort: STUB, log: `${dir}/${language}-server.log` });
		try {
			const startedAt = Date.now();
			const response = await fetch(`${server.url}/runs/stream`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ assistant_id: "agent", input: MESSAGE_INPUT, stream_mode: ["values", "events"] }) });
			const reading = readSse(response, startedAt);
			await wait(LOOK_AFTER_MS);
			const threadsDuring = await threadsSeen(server.url);
			const events = await reading;
			writeFileSync(`${dir}/${language}.stateless-stream.jsonl`, events.map((e) => JSON.stringify(e)).join("\n") + "\n");
			const metadata = events.find((e) => e.event === "metadata")?.data ?? {};
			const tempThreadId = events.find((e) => e.data?.metadata?.thread_id)?.data.metadata.thread_id ?? null;
			const waited = await postJson(`${server.url}/runs/wait`, { assistant_id: "agent", input: MESSAGE_INPUT });
			summary[language] = {
				streamMetadataEvent: metadata,
				threadIdInEventsMetadata: tempThreadId,
				threadsSearchDuringRun: threadsDuring,
				tempThreadDuringRunListed: threadsDuring.some((t) => t.thread_id === tempThreadId),
				threadAfterRun: tempThreadId ? (await getJson(`${server.url}/threads/${tempThreadId}`)).status : null,
				runAfterRun: tempThreadId && metadata.run_id ? (await getJson(`${server.url}/threads/${tempThreadId}/runs/${metadata.run_id}`)).status : null,
				threadsSearchAfter: (await threadsSeen(server.url)).length,
				runsWaitAnswerKeys: Object.keys(waited ?? {}),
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
