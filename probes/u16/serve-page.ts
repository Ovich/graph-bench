// U16 probe: a compiled binary that embeds the generator's React page (HTML import) and
// answers the body probes. Run: bun build --compile probes/u16/serve-page.ts --outfile u16
import { Database } from "bun:sqlite";
import page from "../../apps/page/src/index.html";

const port = Number(process.env.U16_PORT ?? 4816);

async function bodyFacts(req: Request) {
  const raw = new Uint8Array(await req.arrayBuffer());
  const encoding = req.headers.get("content-encoding");
  let decoded: Uint8Array = raw;
  if (encoding === "gzip") decoded = Bun.gunzipSync(raw);
  if (encoding === "zstd") decoded = Bun.zstdDecompressSync(raw);
  return {
    encoding,
    rawLength: raw.length,
    rawSha256: new Bun.CryptoHasher("sha256").update(raw).digest("hex"),
    decodedText: new TextDecoder().decode(decoded),
  };
}

const server = Bun.serve({
  port,
  hostname: "127.0.0.1",
  routes: {
    "/": page,
    "/body": { POST: async (req) => Response.json(await bodyFacts(req)) },
    "/forward": {
      POST: (req) =>
        fetch(`http://127.0.0.1:${port}/body`, {
          method: "POST",
          headers: req.headers,
          body: req.body,
        }),
    },
    "/sqlite": () => {
      const file = `${process.env.TEMP ?? process.env.TMPDIR ?? "/tmp"}/u16-${process.pid}.sqlite`;
      const db = new Database(file, { create: true });
      db.run("create table if not exists t (v text)");
      db.run("insert into t values ('ok')");
      const row = db.query("select v from t").get() as { v: string };
      db.close();
      return Response.json({ file, value: row.v });
    },
  },
});
console.log(`u16 listening ${server.url}`);
