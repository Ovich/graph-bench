// The receiver's /runs/batch and attachments: per tracer (js, py) and per what the receiver's /info offers
// (multipart, multipart with gzip/zstd, batch only), one traced parent and child carrying two attachments. Reads which
// endpoint each tracer used, the encoding, and whether the attachments reached the receiver.
// usage: bun probes/runs-batch/probe.mjs
import { writeFileSync } from "node:fs";
import { REPO, requestsOf, runsOf, startProcess, startReceiver, stopAll } from "../lib/probe-stack.mjs";

const PORT = 4150;
const MODES = {
  multipart: {},
  "multipart-compressed": { PROBE_INFO_FLAGS: JSON.stringify({ gzip_body_enabled: true, zstd_compression_enabled: true }) },
  "batch-only": { PROBE_MULTIPART: "0" },
};
const TRACERS = {
  js: ["bun", [`${import.meta.dir}/traced.mjs`]],
  py: ["uv", ["run", "--project", `${REPO}/examples/py-graph`, "python", `${import.meta.dir}/traced.py`]],
};

const finished = (handle, limitMs = 60_000) => new Promise((done, fail) => {
  const timer = setTimeout(() => fail(new Error("tracer did not finish")), limitMs);
  handle.exited.then(() => { clearTimeout(timer); done(); });
});

const summary = {};
for (const [tracer, [command, args]] of Object.entries(TRACERS)) {
  for (const [mode, env] of Object.entries(MODES)) {
    const dir = `${import.meta.dir}/captures/${tracer}-${mode}`;
    try {
      await startReceiver(PORT, dir, { env });
      const url = `http://127.0.0.1:${PORT}`;
      const traced = startProcess(command, [...args, url], { cwd: REPO, env: { ...process.env, PYTHONUTF8: "1" }, log: `${dir}/tracer.txt` });
      await finished(traced);
      const ingests = requestsOf(dir).filter((r) => r.url.startsWith("/runs"));
      summary[`${tracer} ${mode}`] = {
        endpoints: [...new Set(ingests.map((r) => r.url))],
        encodings: [...new Set(ingests.map((r) => r.encoding))],
        errors: ingests.filter((r) => r.error).map((r) => r.error),
        runs: runsOf(dir).map((r) => ({ name: r.name, attachments: r.attachments ?? null })),
      };
    } catch (error) {
      summary[`${tracer} ${mode}`] = { error: String(error) };
    } finally {
      stopAll();
    }
    console.log(tracer, mode, JSON.stringify(summary[`${tracer} ${mode}`]));
  }
}
writeFileSync(`${import.meta.dir}/captures/summary.json`, JSON.stringify(summary, null, 2));
