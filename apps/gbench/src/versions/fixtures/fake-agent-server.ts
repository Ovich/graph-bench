// A stand-in for a version's Agent Server in versions' and replay's tests: listens on the port it is given, answers `/ok`
// (or, with `never-ready`, 503 for ever; with `crash`, ends at once, saying why). With `warming` it is an Agent Server
// whose graph `agent_js` (nodes plan, write) is read slower than a read's bound for its first 3 s, as a JS server
// compiling a graph on its first read (SH-MJ1).
const [port, mode] = process.argv.slice(2);
if (mode === "crash") {
	console.error("fake server: cannot load graph agent_js");
	process.exit(1);
}
const startedAt = performance.now();
const WARMING_MS = 3_000;
const route = async (request: Request): Promise<Response> => {
	const path = new URL(request.url).pathname;
	if (mode === "never-ready") return new Response("starting", { status: 503 });
	if (mode !== "warming" || path === "/ok") return Response.json({ ok: true });
	if (path === "/info") return Response.json({ langgraph_js_version: "0.0.0" });
	if (path === "/assistants/search")
		return Response.json([{ graph_id: "agent_js", assistant_id: "a1" }]);
	if (performance.now() - startedAt < WARMING_MS) await Bun.sleep(2_000);
	if (path === "/assistants/a1/graph")
		return Response.json({
			nodes: [{ id: "__start__" }, { id: "plan" }, { id: "write" }],
			edges: [],
		});
	if (path === "/assistants/a1/schemas")
		return Response.json({ state_schema: { properties: { topic: {} } } });
	return new Response("no such route", { status: 404 });
};
// on ::1 as `langgraph dev` serves at localhost, never every interface (FIX11)
Bun.serve({ port: Number(port), hostname: "::1", fetch: route });
console.log(`fake server on ${port}${mode ? ` (${mode})` : ""}`);
console.error("fake server: a line on stderr");
