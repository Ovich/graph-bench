// U16 probe: a compiled binary that embeds the generator's React page (HTML import) and
// opens a bun:sqlite file. Run: bun build --compile probes/u16/serve-page.ts --outfile u16
import { Database } from "bun:sqlite";
import page from "../../apps/page/src/index.html";

const port = Number(process.env.U16_PORT ?? 4816);

const server = Bun.serve({
  port,
  hostname: "127.0.0.1",
  routes: {
    "/": page,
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
