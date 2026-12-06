// `--examples` mode's empty Agent Server (dev tooling, never shipped): answers as a LangGraph server that serves no
// graph (or, on `POST /_dev/list`, one graph), so `feed notserved` can show a graph its server stopped listing.
// Run by dev.ts: `bun tools/dev-field/empty-server.ts <port>`.
const port = Number(process.argv[2]);
if (!port) throw new Error("usage: empty-server.ts <port>");
let listed = false;
const server = Bun.serve({
	hostname: "127.0.0.1",
	port,
	fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/ok") return Response.json({ ok: true });
		if (path === "/info")
			return Response.json({
				version: "0.0.0",
				langgraph_py_version: "1.2.25",
			});
		if (path === "/_dev/list" || path === "/_dev/unlist") {
			listed = path === "/_dev/list";
			return Response.json({ listed });
		}
		if (path === "/assistants/search")
			return Response.json(
				listed
					? [
							{
								assistant_id: "dev-wide",
								graph_id: "dev_wide_py",
								name: "dev_wide_py",
								metadata: {},
								config: {},
							},
						]
					: [],
			);
		return new Response("not found", { status: 404 });
	},
});
console.log(`dev empty server listening on 127.0.0.1:${server.port}`);
