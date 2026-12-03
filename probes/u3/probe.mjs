// U3: are stateless runs (POST /runs/wait, no thread) seen through traces, and how are they told from thread runs?
// Per server (js, py): one thread run and one stateless run, the model answered by the stub; the receiver keeps the
// traces. Writes captures/<lang>/ (the receiver's and stub's files) and captures/<lang>/summary.json.
// usage: bun probes/u3/probe.mjs [js|py]...
import { writeFileSync } from "node:fs";
import { metadataOf, runOnThread, runStateless, startReceiver, startServer, startStub, stopAll, waitForRuns } from "../lib/probe-stack.mjs";

const PORTS = { js: { receiver: 4110, stub: 4111, server: 2024 }, py: { receiver: 4112, stub: 4113, server: 2025 } };

const rootSummaryOf = (runs, runId) => {
  const root = runs.find((run) => run.id === runId || metadataOf(run).run_id === runId && !run.parent_run_id);
  if (!root) return { seen: false };
  const meta = metadataOf(root);
  return { seen: true, rootId: root.id, idIsRunId: root.id === runId, name: root.name, thread_id: meta.thread_id ?? null, metadataKeys: Object.keys(meta).sort(), runsInTrace: runs.filter((run) => run.trace_id === root.trace_id).length };
};

for (const language of process.argv.slice(2).length ? process.argv.slice(2) : ["js", "py"]) {
  const ports = PORTS[language];
  const dir = `${import.meta.dir}/captures/${language}`;
  try {
    await startReceiver(ports.receiver, dir);
    await startStub(ports.stub, dir);
    const server = await startServer(language, ports.server, { stubPort: ports.stub, log: `${dir}/server.log`, env: { LANGSMITH_TRACING: "true", LANGSMITH_ENDPOINT: `http://127.0.0.1:${ports.receiver}` } });
    const onThread = await runOnThread(server);
    const stateless = await runStateless(server);
    let runs = await waitForRuns(dir, (run) => run.id === onThread.runId && run.end_time);
    // a stateless run's id is not returned by /runs/wait: find the root that is not the thread run
    runs = await waitForRuns(dir, (run) => !run.parent_run_id && run.id !== onThread.runId && run.end_time, 30_000);
    const statelessRoot = runs.find((run) => !run.parent_run_id && run.id !== onThread.runId);
    const statelessThreadId = statelessRoot ? metadataOf(statelessRoot).thread_id : null;
    const threadStatusOf = async (id) => id ? (await fetch(`${server.url}/threads/${id}`)).status : null;
    const summary = {
      language,
      threadRun: { runId: onThread.runId, threadId: onThread.threadId, ...rootSummaryOf(runs, onThread.runId) },
      statelessRun: statelessRoot ? rootSummaryOf(runs, statelessRoot.id) : { seen: false },
      statelessThreadIdInMetadata: statelessThreadId ?? null,
      // GET /threads/<id> after the run: the thread run's thread is kept; a stateless run's temporary one is deleted
      threadStatusAfter: { threadRun: await threadStatusOf(onThread.threadId), statelessRun: await threadStatusOf(statelessThreadId) },
    };
    writeFileSync(`${dir}/summary.json`, JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    stopAll();
  }
}
