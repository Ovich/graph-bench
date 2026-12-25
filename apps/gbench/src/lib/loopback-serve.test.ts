// T19: `localhost` answers on ::1 as on 127.0.0.1, so a browser never waits out a refusal; stopped, neither answers.
import { expect, test } from "bun:test";
import { serveLoopback } from "./loopback-serve";

const answer = (url: string) =>
	fetch(url)
		.then((response) => response.text())
		.catch(() => "refused");

test("served on both loopback addresses at one port, both stopped together", async () => {
	const server = serveLoopback({ port: 0, fetch: () => new Response("ok") });
	const { port } = server;
	expect(await answer(`http://127.0.0.1:${port}/`)).toBe("ok");
	expect(await answer(`http://[::1]:${port}/`)).toBe("ok");
	await server.stop(true);
	expect(await answer(`http://127.0.0.1:${port}/`)).toBe("refused");
	expect(await answer(`http://[::1]:${port}/`)).toBe("refused");
});
