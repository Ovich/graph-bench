// U14: who started an observed run (the app, Studio, the agent): what the run's metadata, config or headers carry that
// tells them apart. Per server (js-graph, py-graph, and py-graph served with `http.configurable_headers` set in a
// langgraph.json of this folder): runs started as each starter would (Studio: a browser user agent and its Origin; an
// agent: the LangGraph SDK's user agent; an app: its own run metadata), the stub answering. Reads, as the bench would
// after the fact, the run (GET /threads/<id>/runs/<id>: metadata, kwargs.config) and the thread.
// Free: stub only. usage: bun probes/u14/probe.mjs [js|py|py-headers]...
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { getJson, runOnThread, startServer, startStub, stopAll } from "../lib/served-graph-stack.mjs";

const STUB = 4114;
const TARGETS = {
	js: { language: "js", port: 2024 },
	py: { language: "py", port: 2025 },
	"py-headers": { language: "py", port: 2025, projectDir: `${import.meta.dir}/py-headers` },
};
const STARTERS = {
	studio: { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0", origin: "https://smith.langchain.com", "x-probe-starter": "studio" } },
	agent: { headers: { "user-agent": "langgraph-sdk-py/0.4.14", "x-probe-starter": "agent" } },
	app: { headers: { "user-agent": "probe-app/1.0", "x-probe-starter": "app" }, metadata: { started_by: "probe-app" } },
};
const dir = `${import.meta.dir}/captures`;
mkdirSync(dir, { recursive: true });

// a run of some targets keeps what an earlier run wrote for the others
const summary = existsSync(`${dir}/summary.json`) ? JSON.parse(readFileSync(`${dir}/summary.json`, "utf8")) : {};
try {
	await startStub(STUB, dir);
	for (const [target, { language, port, projectDir }] of Object.entries(TARGETS).filter(([t]) => process.argv.length < 3 || process.argv.slice(2).includes(t))) {
		const server = await startServer(language, port, { projectDir, stubPort: STUB, log: `${dir}/${target}-server.log` });
		try {
			summary[target] = {};
			for (const [starter, { headers, metadata }] of Object.entries(STARTERS)) {
				const run = await runOnThread(server, { headers, metadata });
				const apiRun = (await getJson(`${server.url}/threads/${run.threadId}/runs/${run.runId}`)).body;
				const thread = (await getJson(`${server.url}/threads/${run.threadId}`)).body;
				const configurable = apiRun.kwargs?.config?.configurable ?? {};
				summary[target][starter] = {
					sent: { headers, metadata: metadata ?? null },
					runMetadata: apiRun.metadata ?? null,
					configurableFromHeaders: Object.fromEntries(Object.entries(configurable).filter(([k]) => ["user-agent", "origin"].includes(k) || k.startsWith("x-"))),
					configurableKeys: Object.keys(configurable).sort(),
					threadMetadata: thread.metadata ?? null,
				};
			}
		} finally {
			server.stop();
		}
	}
} finally {
	stopAll();
}
writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 2));
for (const [target, starters] of Object.entries(summary)) for (const [starter, seen] of Object.entries(starters)) console.log(target, starter, JSON.stringify(seen.runMetadata), JSON.stringify(seen.configurableFromHeaders));
process.exit(0); // an open socket to a stopped server would otherwise keep the probe alive
