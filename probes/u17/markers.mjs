// U17, part 2: does a request-level `cache_control` count against the four cache markers? Three direct calls to the
// Messages API (Haiku, max_tokens 8): four block markers plus a top-level one; five block markers (the known limit,
// to see its refusal); three block markers plus a top-level one. Logs each answer's status, error and usage to
// captures/markers.jsonl. The key from ANTHROPIC_API_KEY only. usage: bun probes/u17/markers.mjs
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const captures = join(import.meta.dir, "captures");
mkdirSync(captures, { recursive: true });
const log = join(captures, "markers.jsonl");
writeFileSync(log, "");
const key = process.env.ANTHROPIC_API_KEY;
if (!key) throw new Error("markers.mjs needs ANTHROPIC_API_KEY in its environment");
const MARK = { type: "ephemeral" };
const block = (n, marked) => ({ type: "text", text: `Fact ${n}: ${"the lighthouse keeper logs the weather every hour. ".repeat(40)}`, ...(marked ? { cache_control: MARK } : {}) });

const requestOf = (blockMarkers, topLevel) => ({
  model: "claude-haiku-5-5",
  max_tokens: 8,
  system: [1, 2, 3, 4, 5].map((n) => block(n, n <= blockMarkers)),
  messages: [{ role: "user", content: "Say ok." }],
  ...(topLevel ? { cache_control: MARK } : {}),
});

for (const [label, blockMarkers, topLevel] of [["4 blocks + top-level", 4, true], ["5 blocks", 5, false], ["3 blocks + top-level", 3, true]]) {
  const answer = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key },
    body: JSON.stringify(requestOf(blockMarkers, topLevel)),
    signal: AbortSignal.timeout(60_000),
  });
  const body = await answer.json();
  const entry = { label, status: answer.status, error: body.error ?? null, usage: body.usage ?? null };
  appendFileSync(log, `${JSON.stringify(entry)}\n`);
  console.log(JSON.stringify(entry));
}
