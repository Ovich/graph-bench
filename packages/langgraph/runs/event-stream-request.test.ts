// A run's stream opened on a connection of its own: never one an earlier stream left, which the server may have closed
// while it sat idle; and a stream that got no answer says what the connection met, not only that nothing came.
import { afterAll, expect, test } from "bun:test";
import { createServer as createHttpServer } from "node:http";
import { createServer as createTcpServer, type Socket } from "node:net";
import { ServerRefused } from "../agent-server";
import { openEventStream } from "./event-stream-request";
import { RunStream } from "./index";

/** An SSE server counting the connections it was given. */
let connections = 0;
const sse = createHttpServer((request, response) => {
	request.resume();
	request.on("end", () => {
		response.writeHead(200, { "content-type": "text/event-stream" });
		response.end('event: metadata\ndata: {"run_id":"r"}\n\n');
	});
});
sse.on("connection", () => connections++);
/** A server that takes the connection and closes it as soon as a request comes, with no answer. */
const sockets: Socket[] = [];
const closing = createTcpServer((socket) => {
	sockets.push(socket);
	socket.once("data", () => socket.destroy());
});
const portOf = (server: { address(): unknown }) =>
	(server.address() as { port: number }).port;
await Promise.all(
	[sse, closing].map(
		(server) =>
			new Promise<void>((done) => server.listen(0, "127.0.0.1", done)),
	),
);
afterAll(() => {
	for (const socket of sockets) socket.destroy();
	sse.close();
	closing.close();
});

test("each stream has a connection of its own, none kept from the one before", async () => {
	const url = `http://127.0.0.1:${portOf(sse)}/threads/t/runs/stream`;
	const before = connections;
	for (let at = 0; at < 3; at++) {
		const opened = await openEventStream(url, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: "{}",
		});
		for await (const _ of opened.body) {
		}
	}
	expect(connections - before).toBe(3);
});

test("a stream whose connection is closed before any answer says so, with its code", async () => {
	const server = { url: `http://127.0.0.1:${portOf(closing)}`, headers: {} };
	const failed = await (async () => {
		for await (const _ of RunStream.start(server, "t", {
			assistantId: "a",
			input: {},
		} as never)) {
		}
	})().catch((error) => error);
	expect(failed).toBeInstanceOf(ServerRefused);
	expect(failed.message).toMatch(
		/^\/threads\/t\/runs\/stream: the connection was closed before an answer \((ECONNRESET|socket hang up)\)$/i,
	);
});

test("nothing listening is said as such", async () => {
	const free = createTcpServer();
	await new Promise<void>((done) => free.listen(0, "127.0.0.1", done));
	const port = portOf(free);
	await new Promise((done) => free.close(done));
	const failed = await (async () => {
		for await (const _ of RunStream.start(
			{ url: `http://127.0.0.1:${port}`, headers: {} } as never,
			"t",
			{ assistantId: "a", input: {} } as never,
		)) {
		}
	})().catch((error) => error);
	expect(failed.message).toBe(
		"/threads/t/runs/stream: the connection was refused (ECONNREFUSED): nothing listens there",
	);
});

test("a localhost stream reaches a server on one loopback alone, the Host header as given", async () => {
	for (const loopback of ["::1", "127.0.0.1"]) {
		let host = "";
		const alone = createHttpServer((request, response) => {
			host = request.headers.host ?? "";
			response.writeHead(200, { "content-type": "text/event-stream" });
			response.end();
		});
		// loopback-guard: `loopback` is "::1" or "127.0.0.1", each loopback alone in turn
		await new Promise<void>((done) => alone.listen(0, loopback, done));
		const port = portOf(alone);
		const opened = await openEventStream(`http://localhost:${port}/ok`, {
			method: "GET",
			headers: {},
		});
		alone.close();
		expect(opened.status).toBe(200);
		expect(host).toBe(`localhost:${port}`);
	}
});
