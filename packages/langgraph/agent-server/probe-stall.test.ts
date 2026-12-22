// V4-3b: the watch's probe times the server, never the bench's own loop held up by its other work.
import { afterAll, expect, test } from "bun:test";
import { REQUEST_TIMEOUT_MS } from "./consts";
import { AgentServer } from "./index";

/** An Agent Server that answers its liveness at once, as the example servers do (~1 ms). */
const answering = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/ok") return Response.json({ ok: true });
		if (path === "/info")
			return Response.json({ langgraph_py_version: "0.0.0" });
		return new Response("not found", { status: 404 });
	},
});
/** A server that takes the request and never answers it: a hung server. */
const silent = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch: () => new Promise<Response>(() => {}),
});
afterAll(() => {
	answering.stop(true);
	silent.stop(true);
});

test("a probe answered while the bench's own loop was held up past the bound is no miss", async () => {
	const probing = AgentServer.probe({
		url: `http://127.0.0.1:${answering.port}`,
		headers: {},
	});
	// the bench busy on its own work (a 2-7 s /api/state with four walkers), as the vk4 walk saw
	Bun.sleepSync(REQUEST_TIMEOUT_MS + 700);
	expect((await probing).ok).toBe(true);
});

test("a server that does not answer is still a miss, within the bound", async () => {
	const started = performance.now();
	const probed = await AgentServer.probe({
		url: `http://127.0.0.1:${silent.port}`,
		headers: {},
	});
	expect(probed).toMatchObject({ ok: false, why: "timeout" });
	expect(performance.now() - started).toBeLessThan(REQUEST_TIMEOUT_MS + 700);
});
