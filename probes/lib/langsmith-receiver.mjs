// A LangSmith stand-in for the probes: answers /info, takes /runs/multipart and /runs/batch, and writes every run it
// was sent, its post and patches merged by id, to <dir>/runs.jsonl (rewritten on each request), each request's shape
// to <dir>/requests.jsonl. Header values are never written (a key travels in them).
// Each run carries `receivedAt` (ms since the receiver started) of its first and `lastReceivedAt` of its last part.
// usage: bun probes/lib/langsmith-receiver.mjs <port> <capture-dir> [<forward-url>]
//   env PROBE_MULTIPART=0 answers /info without the multipart endpoint (the tracer then sends /runs/batch);
//   env PROBE_INFO_FLAGS='{"gzip_body_enabled":true}' sets /info's instance_flags;
//   <forward-url>: every request but /info is also sent, raw bytes and headers (hop-by-hop ones dropped), to it.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { gunzipSync } from "node:zlib";

const [portArg, dir, forwardUrl] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/requests.jsonl`, "");
const runsById = new Map();
const T0 = Date.now();

const INFO = {
  version: "probe",
  instance_flags: JSON.parse(process.env.PROBE_INFO_FLAGS ?? "{}"),
  batch_ingest_config: { use_multipart_endpoint: process.env.PROBE_MULTIPART !== "0", size_limit: 100, size_limit_bytes: 20_971_520, scale_up_qsize_trigger: 1000, scale_up_nthreads_limit: 16, scale_down_nempty_trigger: 4 },
};

const mergeRun = (run) => {
  const now = Date.now() - T0;
  const held = runsById.get(run.id);
  runsById.set(run.id, { ...(held ?? {}), ...run, receivedAt: held?.receivedAt ?? now, lastReceivedAt: now });
};

const decodedBody = (raw, encoding) => {
  if (encoding === "gzip") return gunzipSync(raw);
  if (encoding === "zstd") return Buffer.from(Bun.zstdDecompressSync(raw));
  return raw;
};

const forwardCopy = async (req, raw) => {
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !["host", "content-length", "connection", "transfer-encoding"].includes(k)));
  try {
    const answer = await fetch(forwardUrl + req.url, { method: req.method, headers, body: req.method === "GET" ? undefined : raw, signal: AbortSignal.timeout(10_000) });
    return answer.status;
  } catch (error) { return String(error.name); }
};

/** A multipart part is named `post.<id>`, `patch.<id>`, or `<op>.<id>.<field>` (inputs, outputs, events…). */
const takeMultipart = async (body, type) => {
  const form = await new Response(body, { headers: { "content-type": type } }).formData();
  for (const [name, value] of form.entries()) {
    const [, id, field] = name.split(".");
    const text = typeof value === "string" ? value : await value.text();
    if (name.startsWith("attachment.")) { mergeRun({ id, attachments: [...(runsById.get(id)?.attachments ?? []), field] }); continue; }
    const parsed = JSON.parse(text);
    mergeRun(field ? { id, [field]: parsed } : { ...parsed, id });
  }
};

const takeBatch = (body) => {
  const { post = [], patch = [] } = JSON.parse(body.toString("utf8"));
  for (const run of [...post, ...patch]) mergeRun(run);
};

createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", async () => {
    const raw = Buffer.concat(chunks);
    const entry = { t: Date.now() - T0, method: req.method, url: req.url, type: req.headers["content-type"] ?? null, encoding: req.headers["content-encoding"] ?? null, bytes: raw.length, userAgent: req.headers["user-agent"] ?? null };
    try {
      const body = decodedBody(raw, req.headers["content-encoding"]);
      if (req.url?.startsWith("/runs/multipart")) await takeMultipart(body, req.headers["content-type"]);
      else if (req.url?.startsWith("/runs/batch")) takeBatch(body);
      else if (req.method === "POST" && req.url === "/runs") mergeRun(JSON.parse(body.toString("utf8")));
      else if (req.method === "PATCH" && req.url?.startsWith("/runs/")) mergeRun({ ...JSON.parse(body.toString("utf8")), id: req.url.split("/")[2] });
    } catch (error) { entry.error = String(error); }
    if (forwardUrl && !req.url?.startsWith("/info")) entry.forwarded = await forwardCopy(req, raw);
    appendFileSync(`${dir}/requests.jsonl`, `${JSON.stringify(entry)}\n`);
    writeFileSync(`${dir}/runs.jsonl`, [...runsById.values()].map((r) => JSON.stringify(r)).join("\n") + "\n");
    res.writeHead(200, { "content-type": "application/json" });
    res.end(req.url?.startsWith("/info") ? JSON.stringify(INFO) : "{}");
  });
}).listen(Number(portArg), "127.0.0.1", () => console.log(`langsmith receiver on ${portArg} -> ${dir} (pid ${process.pid})`));
