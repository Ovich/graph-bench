import { afterAll, expect, test } from "bun:test";
import { AgentServer, ServerRefused } from "./index";

// A server whose schemas take 300 ms, as a JS server inferring an Annotation graph's: each request counted.
let requests = 0;
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	async fetch() {
		requests++;
		await Bun.sleep(300);
		return Response.json({ graph_id: "g" });
	},
});
afterAll(() => server.stop(true));
const connection = { url: `http://127.0.0.1:${server.port}`, headers: {} };

test("readers of one graph's schemas share one request; a short bound gives up without cutting it (T34)", async () => {
	requests = 0;
	const short = AgentServer.schemas(
		{ ...connection, readLimitMs: 50 },
		"a",
	).catch((error) => error);
	const waited = AgentServer.schemas(
		{ ...connection, readLimitMs: 5_000 },
		"a",
	);
	expect(await short).toBeInstanceOf(ServerRefused);
	expect((await waited).graph_id).toBe("g");
	expect(requests).toBe(1);
	// once answered, the next read is a request of its own
	await AgentServer.schemas({ ...connection, readLimitMs: 5_000 }, "a");
	expect(requests).toBe(2);
});
