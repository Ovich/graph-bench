// A port nothing listens on, as the system gives one on the loopback (from its ephemeral range, never 2024): two suites
// asking at once get two. For a test that must name its port before what serves it starts.
export function freeLoopbackPort(): number {
	const probe = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Response(""),
	});
	const port = probe.port as number;
	probe.stop(true);
	return port;
}
