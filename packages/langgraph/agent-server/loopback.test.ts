// The loopback rule (grounding#D10, #1118): a bare port finds a server on `::1` only and one on `127.0.0.1` only.
import { afterAll, expect, test } from "bun:test";
import { AgentServer, MalformedServerAddress } from ".";

const scratchServers: Array<{ stop(force?: boolean): void }> = [];
afterAll(() => {
	for (const server of scratchServers) server.stop(true);
});

/** A server on that loopback alone, at a port the system gives: two suites at once never share one. */
function scratchAgentServer(hostname: string): number {
	// loopback-guard: `hostname` is one of the loopback addresses the test walks
	const server = Bun.serve({
		hostname,
		port: 0,
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/ok") return Response.json({ ok: true });
			if (path === "/info")
				return Response.json({ langgraph_py_version: "0.0.0" });
			return new Response("not found", { status: 404 });
		},
	});
	scratchServers.push(server);
	return server.port as number;
}

test.each([["::1"], ["127.0.0.1"]])(
	"a bare port finds a server listening on %s only",
	async (hostname) => {
		const port = scratchAgentServer(hostname);
		const server = await AgentServer.connect(String(port), {
			timeoutMs: 3_000,
		});
		expect(server.ok).toBe(true);
	},
);

test("a port nothing listens on is refused within its bound", async () => {
	// a port the system gave a moment ago, given back: nothing listens there
	const gone = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Response(""),
	});
	const port = String(gone.port);
	gone.stop(true);
	const server = await AgentServer.connect(port, { timeoutMs: 1_000 });
	expect(server).toMatchObject({ ok: false, why: "refused" });
});

test("host:port without a scheme reads as http://host:port", async () => {
	const port = scratchAgentServer("127.0.0.1");
	const server = await AgentServer.connect(`localhost:${port}`, {
		timeoutMs: 3_000,
	});
	expect(server.ok).toBe(true);
});

test("a value that is no server address is refused as malformed, never as unreachable", async () => {
	await expect(
		AgentServer.connect("localhost:not-a-port"),
	).rejects.toBeInstanceOf(MalformedServerAddress);
});
