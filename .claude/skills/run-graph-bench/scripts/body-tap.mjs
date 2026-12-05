#!/usr/bin/env node
// body-tap.mjs <port> <upstream-port> <dir>
// body-tap.mjs diff <sent.body> <base.body>
// The pass's eyes on what the bench's own client sends (sprint 5, D10): never the bench's, which knows only its
// GBENCH_ANTHROPIC_BASE_URL (experience-fixes#D25). The walk points that variable here; the tap forwards every request untouched to the stand-in on
// 127.0.0.1:<upstream-port> and streams its answer back as it comes (the send order and its timing unchanged).
// tap   listens on 127.0.0.1:<port> only; keeps each request's body bytes as <dir>/<n>.body (n from 0001) and appends
//       one line to <dir>/sends.jsonl: {n, at, firstByteAt, endedAt, method, path, status, version, beta, key, auth,
//       bytes, sha256, file}. version is the anthropic-version header, beta the anthropic-beta header or null; key is
//       "placeholder" (x-api-key is stub-not-a-key), "absent" or "other", auth "present" or "absent": never a header's
//       value, on disk or on screen. firstByteAt is when the answer's first bytes came (the stand-in holds
//       message_start STUB_FIRST_MS), so a try sent "once try 1's answer began" has its at after try 1's firstByteAt.
//       Ready line (stdout): "body tap on 127.0.0.1:<port> -> 127.0.0.1:<upstream-port>". Each forward bounded (300 s).
// diff  compares a body the tap kept with the body it should be: "stream":true, taken from right after the sent
//       body's opening { (D10: inserted there at send, outside every block's span), then the bytes compared. Prints
//       one JSON line: {same, streamAt1, sentBytes, baseBytes} and, when not the same, the common prefix and suffix
//       lengths, baseRegion [from, to) (the base's differing bytes, as offsets), and both regions cut to 300 chars.
//       One edited file gives one region; it must lie inside that file's span in .lab/index.json.
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { join, resolve } from "node:path";

const [mode, a, b] = process.argv.slice(2);
const usage = "usage: body-tap.mjs <port> <upstream-port> <dir>\n       body-tap.mjs diff <sent.body> <base.body>";

if (mode === "diff") {
  if (!a || !b) { console.error(usage); process.exit(2); }
  const ins = Buffer.from('"stream":true,');
  let sent = readFileSync(a);
  const base = readFileSync(b);
  const streamAt1 = sent[0] === 0x7b && sent.subarray(1, 1 + ins.length).equals(ins);
  if (streamAt1) sent = Buffer.concat([sent.subarray(0, 1), sent.subarray(1 + ins.length)]);
  const out = { same: sent.equals(base), streamAt1, sentBytes: sent.length, baseBytes: base.length };
  if (!out.same) {
    let p = 0;
    while (p < sent.length && p < base.length && sent[p] === base[p]) p++;
    let q = 0;
    while (q < sent.length - p && q < base.length - p && sent[sent.length - 1 - q] === base[base.length - 1 - q]) q++;
    const cut = (buf) => { const s = buf.toString("utf8"); return s.length > 300 ? `${s.slice(0, 150)} … ${s.slice(-150)}` : s; };
    Object.assign(out, { prefix: p, suffix: q, baseRegion: [p, base.length - q], base: cut(base.subarray(p, base.length - q)), sent: cut(sent.subarray(p, sent.length - q)) });
  }
  console.log(JSON.stringify(out));
  process.exit(0);
}

const port = Number(mode), upstream = Number(a);
if (!port || !upstream || !b) { console.error(usage); process.exit(2); }
const dir = resolve(b);
mkdirSync(dir, { recursive: true });
let n = readdirSync(dir).filter((f) => /^\d{4}\.body$/.test(f)).length;
const header = (h) => (Array.isArray(h) ? h.join(",") : h ?? null);

createServer((req, res) => {
  const at = new Date().toISOString();
  const k = String(++n).padStart(4, "0");
  const key = req.headers["x-api-key"] === undefined ? "absent" : req.headers["x-api-key"] === "stub-not-a-key" ? "placeholder" : "other";
  const chunks = [];
  const fact = { n: k, at, firstByteAt: null, endedAt: null, method: req.method, path: req.url, status: null, version: header(req.headers["anthropic-version"]), beta: header(req.headers["anthropic-beta"]), key, auth: req.headers.authorization === undefined ? "absent" : "present" };
  const done = () => { if (fact.endedAt) return; fact.endedAt = new Date().toISOString(); const body = Buffer.concat(chunks); const file = join(dir, `${k}.body`); writeFileSync(file, body); appendFileSync(join(dir, "sends.jsonl"), `${JSON.stringify({ ...fact, bytes: body.length, sha256: createHash("sha256").update(body).digest("hex"), file })}\n`); };
  const up = request({ host: "127.0.0.1", port: upstream, method: req.method, path: req.url, headers: { ...req.headers, host: `127.0.0.1:${upstream}` }, timeout: 300_000 }, (ur) => {
    fact.status = ur.statusCode;
    res.writeHead(ur.statusCode ?? 502, ur.headers);
    ur.once("data", () => { fact.firstByteAt = new Date().toISOString(); });
    ur.pipe(res);
    ur.on("end", done);
    ur.on("error", done);
  });
  up.on("timeout", () => up.destroy(new Error("upstream past 300 s")));
  up.on("error", (e) => { fact.status ??= 502; if (!res.headersSent) res.writeHead(502, { "content-type": "application/json" }); res.end(JSON.stringify({ type: "error", error: { type: "tap_error", message: `body tap: ${e.message}` } })); done(); });
  req.on("data", (c) => { chunks.push(c); up.write(c); });
  req.on("end", () => up.end());
  req.on("error", () => up.destroy());
  res.on("error", () => {});
}).on("clientError", (_e, socket) => socket.destroy())
  .listen(port, "127.0.0.1", () => console.log(`body tap on 127.0.0.1:${port} -> 127.0.0.1:${upstream}`));
