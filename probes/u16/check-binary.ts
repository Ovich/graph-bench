// U16 check: starts the compiled binary, checks each fact, stops it by its PID.
// Run: bun probes/u16/check-binary.ts <path-to-binary>
const binary = process.argv[2];
if (!binary) throw new Error("usage: bun check-binary.ts <binary>");
const port = 4816;
const base = `http://127.0.0.1:${port}`;
const child = Bun.spawn([binary], { env: { ...process.env, U16_PORT: String(port) }, stdout: "inherit", stderr: "inherit", windowsHide: true });
const failures: string[] = [];
const check = (name: string, ok: boolean, detail: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name} ${JSON.stringify(detail)}`);
  if (!ok) failures.push(name);
};

try {
  const deadline = Date.now() + 15_000;
  let html = "";
  while (Date.now() < deadline) {
    try { html = await (await fetch(`${base}/`)).text(); break; } catch { await Bun.sleep(250); }
  }
  check("page html", html.includes('id="root"'), html.slice(0, 80));
  const script = html.match(/<script[^>]+src="([^"]+)"/)?.[1];
  const js = script ? await (await fetch(new URL(script, base))).text() : "";
  check("page js bundle", js.length > 1000, { script, length: js.length });

  const db = await (await fetch(`${base}/sqlite`)).json();
  check("bun:sqlite file", db.value === "ok", db);
} finally {
  child.kill();
  await child.exited;
}
if (failures.length) { console.error(`failed: ${failures.join(", ")}`); process.exit(1); }
console.log("u16: all facts hold");
