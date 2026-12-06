// `--examples` mode's page server (dev tooling, never shipped): the page with hot reload on 2190, and the real instance's
// read API behind it. It holds the instance's session itself (it mints a link with the instance's secret and keeps the
// cookie), so the URL stays fixed and token-free across reloads and instance restarts. 127.0.0.1 only.
// Run by dev.ts: `bun tools/dev-field/instance-proxy.ts <port> <instance port> <instance secret>`.
import pageHtml from "./page/index.html";

const [portText, instancePortText, secret] = process.argv.slice(2);
if (!portText || !instancePortText || !secret)
	throw new Error("usage: instance-proxy.ts <port> <instance port> <secret>");
const port = Number(portText);
const origin = `http://127.0.0.1:${instancePortText}`;
let cookie: string | null = null;

/** A fresh page session: the instance's one-time link, spent here, never shown. */
async function session(): Promise<string> {
	const minted = await fetch(`${origin}/_instance/link`, {
		method: "POST",
		headers: { authorization: `Bearer ${secret}` },
	});
	const { link } = (await minted.json()) as { link: string };
	const spent = await fetch(link, {
		redirect: "manual",
		headers: { accept: "text/html" },
	});
	const set = spent.headers.get("set-cookie");
	if (!set) throw new Error("the instance gave no session");
	return (set.split(";")[0] as string).trim();
}

async function forward(request: Request): Promise<Response> {
	const url = new URL(request.url);
	const body = ["GET", "HEAD"].includes(request.method)
		? undefined
		: await request.arrayBuffer();
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			cookie ??= await session();
			const answer = await fetch(`${origin}${url.pathname}${url.search}`, {
				method: request.method,
				body,
				headers: {
					cookie,
					origin,
					"content-type": request.headers.get("content-type") ?? "",
				},
				signal: request.signal,
			});
			if (answer.status !== 401) return answer;
		} catch (error) {
			if (attempt === 1)
				return new Response(`the dev instance is not answering: ${error}`, {
					status: 502,
				});
		}
		cookie = null;
	}
	return new Response("no session", { status: 401 });
}

const hostIsOurs = (request: Request) =>
	[`127.0.0.1:${port}`, `localhost:${port}`].includes(
		request.headers.get("host") ?? "",
	);
const ours =
	(answer: (request: Request) => Response | Promise<Response>) =>
	(request: Request) =>
		hostIsOurs(request)
			? answer(request)
			: new Response("refused: unknown Host", { status: 403 });

const server = Bun.serve({
	hostname: "127.0.0.1",
	port,
	development: { hmr: true, console: false },
	routes: {
		"/": pageHtml,
		"/__dev-field.json": ours(() => Response.json({ mode: "examples" })),
		"/api/live": (request, srv) => {
			srv.timeout(request, 0);
			return ours(forward)(request);
		},
		"/api/*": ours(forward),
	},
	fetch: () => new Response("not found", { status: 404 }),
});
console.log(`dev page listening on 127.0.0.1:${server.port}`);
