// What a command meets where a bench of 0.4.24 runs: one port for the page and the commands, and no other known.
// `bun bench-of-0-4-24.fixture.ts <port> <folder> <version>` prints each request it gets, and ends once asked to stop.
const [port, folder, version] = process.argv.slice(2);
Bun.serve({
	hostname: "127.0.0.1",
	port: Number(port),
	fetch: async (request) => {
		const { pathname } = new URL(request.url);
		console.log(`${request.method} ${pathname}`);
		if (pathname === "/_instance/ping")
			return Response.json({
				folder,
				pid: process.pid,
				version,
				authHeader: false,
			});
		if (pathname === "/_instance/stop") {
			setTimeout(() => process.exit(0), 50);
			return Response.json({ stopping: true });
		}
		const { verb } = (await request.json()) as { verb: string };
		const answer = {
			kind: verb,
			address: "gbench://",
			data: null,
			truncated: false,
			next: [],
			text: "answered by 0.4.24",
			exit: 0,
		};
		return new Response(`${JSON.stringify({ answer })}\n`);
	},
});
console.log("up");
