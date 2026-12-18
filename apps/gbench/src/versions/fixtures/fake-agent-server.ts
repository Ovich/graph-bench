// A stand-in for a version's Agent Server in versions' tests: listens on the port it is given, answers `/ok`
// (or, with `never-ready`, 503 for ever).
const [port, mode] = process.argv.slice(2);
Bun.serve({
	port: Number(port),
	hostname: "::",
	fetch: () =>
		mode === "never-ready"
			? new Response("starting", { status: 503 })
			: Response.json({ ok: true }),
});
