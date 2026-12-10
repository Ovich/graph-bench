// `--examples` mode's page server (dev tooling, never shipped): the page with hot reload on 2190, and the real instance's
// read API behind it, forwarded as is: the instance's page and API are plain (index#1242 A, rule 0d). 127.0.0.1 only.
// Run by dev.ts: `bun tools/dev-field/instance-proxy.ts <port> <instance port>` (a third argument is ignored).
import pageHtml from "./page/index.html";

const [portText, instancePortText] = process.argv.slice(2);
if (!portText || !instancePortText)
	throw new Error("usage: instance-proxy.ts <port> <instance port>");
const port = Number(portText);
const origin = `http://127.0.0.1:${instancePortText}`;
async function forward(request: Request): Promise<Response> {
	const url = new URL(request.url);
	const body = ["GET", "HEAD"].includes(request.method)
		? undefined
		: await request.arrayBuffer();
	try {
		return await fetch(`${origin}${url.pathname}${url.search}`, {
			method: request.method,
			body,
			headers: { "content-type": request.headers.get("content-type") ?? "" },
			signal: request.signal,
		});
	} catch (error) {
		return new Response(`the dev instance is not answering: ${error}`, {
			status: 502,
		});
	}
}

const server = Bun.serve({
	hostname: "127.0.0.1",
	port,
	development: { hmr: true, console: false },
	routes: {
		"/": pageHtml,
		"/__dev-field.json": () => Response.json({ mode: "examples" }),
		"/api/live": (request, srv) => {
			srv.timeout(request, 0);
			return forward(request);
		},
		"/api/*": forward,
	},
	fetch: () => new Response("not found", { status: 404 }),
});
console.log(`dev page listening on 127.0.0.1:${server.port}`);
