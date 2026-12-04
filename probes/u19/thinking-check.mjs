// U19: which thinking setting claude-haiku-5-5 takes (one direct call per setting given; the key from
// ANTHROPIC_API_KEY only). usage: bun probes/u19/thinking-check.mjs enabled|adaptive
const type = process.argv[2] ?? "enabled";
const thinking = type === "enabled" ? { type, budget_tokens: 1024 } : { type };
const answer = await fetch("https://api.anthropic.com/v1/messages", {
  method: "POST",
  headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": process.env.ANTHROPIC_API_KEY },
  body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 2048, thinking, messages: [{ role: "user", content: "Name one colour." }] }),
  signal: AbortSignal.timeout(60_000),
});
const body = await answer.json();
console.log(JSON.stringify({ thinking, status: answer.status, error: body.error ?? null, blocks: body.content?.map((b) => b.type), usage: body.usage }));
