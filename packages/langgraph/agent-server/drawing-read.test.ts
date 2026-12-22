import { afterAll, expect, test } from "bun:test";
import { AgentServer } from "./index";

// A server that draws its graph at once, as the example servers do (~5 ms).
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch: () => Response.json({ nodes: [{ id: "agent" }], edges: [] }),
});
afterAll(() => server.stop(true));
const connection = { url: `http://127.0.0.1:${server.port}`, headers: {} };

test("a drawing read outlives a bench busy for 2 s: the server's answer is not cut by the watch's 1.5 s bound (D1-6)", async () => {
	const reading = AgentServer.graph(connection, "a", { xray: true });
	// the bench's own loop held up (a page load's records work on a busy instance), as the vk4 walk saw: 3-8 s answers
	Bun.sleepSync(2_000);
	expect((await reading).nodes).toEqual([{ id: "agent" }]);
});
