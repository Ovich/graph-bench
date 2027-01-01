// A request the page's thread has no answer to, asked of the machinery as it came and its answer streamed back as it is
// made: no time limit, and a caller that leaves ends the request there too.

/** Between one connection's two ends, never handed on. */
const OF_THE_CONNECTION = ["connection", "keep-alive", "transfer-encoding"];

const withoutConnection = (headers: Headers): Headers => {
	const kept = new Headers(headers);
	for (const name of OF_THE_CONNECTION) kept.delete(name);
	return kept;
};

export const handingOnTo =
	(machinery: string) =>
	async (
		request: Request,
		server: Bun.Server<undefined>,
	): Promise<Response> => {
		server.timeout(request, 0);
		const { pathname, search } = new URL(request.url);
		const isBodiless = ["GET", "HEAD"].includes(request.method);
		try {
			const answer = await fetch(`${machinery}${pathname}${search}`, {
				method: request.method,
				headers: withoutConnection(request.headers),
				body: isBodiless ? undefined : await request.arrayBuffer(),
				redirect: "manual",
				decompress: false,
				signal: request.signal,
				// Bun ends a silent request after 5 minutes otherwise
				timeout: false,
			} as BunFetchRequestInit);
			return new Response(answer.body, {
				status: answer.status,
				headers: withoutConnection(answer.headers),
			});
		} catch {
			return new Response("the bench is not answering", { status: 502 });
		}
	};
