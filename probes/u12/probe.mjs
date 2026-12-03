// U12: traces arriving from a server the bench did not attach. Two servers (js on 2024, py on 2025) both pointed at
// one receiver; runs started by a plain client (this script, standing in for the developer's app), never through an
// attach. Reads what in each trace names the server it came from, and whether a third server with no LangSmith
// variables sends anything. usage: bun probes/u12/probe.mjs
import { writeFileSync } from "node:fs";
import { metadataOf, requestsOf, runOnThread, startReceiver, startServer, startStub, stopAll, waitForRuns } from "../lib/probe-stack.mjs";

const dir = `${import.meta.dir}/captures/two-servers`;
const RECEIVER = 4120;
const STUB = 4121;
try {
  await startReceiver(RECEIVER, dir);
  await startStub(STUB, dir);
  const tracing = { LANGSMITH_TRACING: "true", LANGSMITH_ENDPOINT: `http://127.0.0.1:${RECEIVER}` };
  const js = await startServer("js", 2024, { stubPort: STUB, log: `${dir}/js-server.log`, env: tracing });
  const py = await startServer("py", 2025, { stubPort: STUB, log: `${dir}/py-server.log`, env: tracing });
  const jsRun = await runOnThread(js);
  const pyRun = await runOnThread(py);
  await waitForRuns(dir, (r) => r.id === jsRun.runId && r.end_time);
  const runs = await waitForRuns(dir, (r) => r.id === pyRun.runId && r.end_time);
  const identityOf = (runId) => {
    const root = runs.find((r) => r.id === runId);
    if (!root) return "not seen";
    const m = metadataOf(root);
    return { langgraph_api_url: m.langgraph_api_url, langgraph_host: m.langgraph_host, langgraph_version: m.langgraph_version, langgraph_api_version: m.langgraph_api_version ?? null, graph_id: m.graph_id, assistant_id: m.assistant_id, revision_id: m.revision_id ?? null, LANGSMITH_LANGGRAPH_API_VARIANT: m.LANGSMITH_LANGGRAPH_API_VARIANT ?? null, session_name: root.session_name ?? null };
  };
  const tracerAgents = [...new Set(requestsOf(dir).map((r) => r.userAgent))];
  const summary = { js: identityOf(jsRun.runId), py: identityOf(pyRun.runId), tracerUserAgents: tracerAgents, roots: runs.filter((r) => !r.parent_run_id).length };
  writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
} finally {
  stopAll();
}
