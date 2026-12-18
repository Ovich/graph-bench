// The loopback rule (grounding#D10, #1118): a bare port finds a server on `::1` only and one on `127.0.0.1` only.
import { afterAll, expect, test } from "bun:test";
import { AgentServer, MalformedServerAddress } from ".";

const scratchServers: Array<{ stop(force?: boolean): void }> = [];
afterAll(() => {
	for (const server of scratchServers) server.stop(true);
});

function scratchAgentServer(hostname: string, port: number) {
	// loopback-guard: `hostname` is one of the loopback addresses the test walks
	const server = Bun.serve({
		hostname,
		port,
		fetch(request) {
			const path = new URL(request.url).pathname;
			if (path === "/ok") return Response.json({ ok: true });
			if (path === "/info")
				return Response.json({ langgraph_py_version: "0.0.0" });
			return new Response("not found", { status: 404 });
		},
	});
	scratchServers.push(server);
}

test.each([
	["::1", 4171],
	["127.0.0.1", 4172],
])(
	"a bare port finds a server listening on %s only",
	async (hostname, port) => {
		scratchAgentServer(hostname, port);
		const server = await AgentServer.connect(String(port), {
			timeoutMs: 3_000,
		});
		expect(server.ok).toBe(true);
	},
);

test("a port nothing listens on is refused within its bound", async () => {
	const server = await AgentServer.connect("4173", { timeoutMs: 1_000 });
	expect(server).toMatchObject({ ok: false, why: "refused" });
});

test("host:port without a scheme reads as http://host:port", async () => {
	scratchAgentServer("127.0.0.1", 4180);
	const server = await AgentServer.connect("localhost:4180", {
		timeoutMs: 3_000,
	});
	expect(server.ok).toBe(true);
});

test("a value that is no server address is refused as malformed, never as unreachable", async () => {
	await expect(
		AgentServer.connect("localhost:not-a-port"),
	).rejects.toBeInstanceOf(MalformedServerAddress);
});
