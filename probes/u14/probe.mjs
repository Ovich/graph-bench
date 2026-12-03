// U14: who started an observed run (the app, Studio, an agent)? Per server (js, py): runs started by clients that
// differ as each starter would (a browser-like Studio request with its Origin, the LangGraph SDK's user agent, an app
// sending its own run metadata), the model answered by the stub. Reads what of it the trace and GET /runs keep.
// usage: bun probes/u14/probe.mjs [js|py]...
import { writeFileSync } from "node:fs";
import { metadataOf, runOnThread, startReceiver, startServer, startStub, stopAll, waitForRuns } from "../lib/probe-stack.mjs";

const PORTS = { js: { receiver: 4140, stub: 4141, server: 2024 }, py: { receiver: 4142, stub: 4143, server: 2025 } };

const STARTERS = {
  studio: { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0", origin: "https://smith.langchain.com", "x-probe-starter": "studio" } },
  sdk: { headers: { "user-agent": "langgraph-sdk-py/0.4.14", "x-probe-starter": "sdk" } },
  app: { headers: { "user-agent": "probe-app/1.0", "x-probe-starter": "app" }, metadata: { started_by: "probe-app" } },
};

for (const language of process.argv.slice(2).length ? process.argv.slice(2) : ["js", "py"]) {
  const ports = PORTS[language];
  const dir = `${import.meta.dir}/captures/${language}`;
  try {
    await startReceiver(ports.receiver, dir);
    await startStub(ports.stub, dir);
    const server = await startServer(language, ports.server, { stubPort: ports.stub, log: `${dir}/server.log`, env: { LANGSMITH_TRACING: "true", LANGSMITH_ENDPOINT: `http://127.0.0.1:${ports.receiver}` } });
    const summary = { language, starters: {} };
    for (const [starter, { headers, metadata }] of Object.entries(STARTERS)) {
      const run = await runOnThread(server, { headers, metadata });
      const runs = await waitForRuns(dir, (r) => r.id === run.runId && r.end_time);
      const root = runs.find((r) => r.id === run.runId);
      const apiRun = await (await fetch(`${server.url}/threads/${run.threadId}/runs/${run.runId}`)).json();
      const model = runs.find((r) => r.trace_id === run.runId && r.run_type === "llm");
      summary.starters[starter] = {
        sent: { headers, metadata: metadata ?? null },
        traceRootMetadata: root ? metadataOf(root) : "not seen",
        llmRunMetadataHasUserAgent: model ? "user-agent" in metadataOf(model) : "no llm run",
        apiRunMetadata: apiRun.metadata ?? null,
        apiRunKwargsConfigurable: apiRun.kwargs?.config?.configurable ?? null,
      };
    }
    writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    stopAll();
  }
}
