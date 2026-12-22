// Every POST of the hub and the instance takes only `application/json` (AGENTS.md rule 0d's exception, T98): a website
// can't send one across sites without a CORS preflight, which no route answers. No token, no Host or Origin check.

/** Whether the request says its body is JSON, whatever its charset. */
const isJson = (request: Request) =>
	request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ===
	"application/json";

/** A POST route that refuses, changing nothing, any body not sent as JSON (415). */
export const jsonPostOnly =
	<Rest extends unknown[], R extends Request>(
		answer: (request: R, ...rest: Rest) => Response | Promise<Response>,
	) =>
	(request: R, ...rest: Rest): Response | Promise<Response> =>
		isJson(request)
			? answer(request, ...rest)
			: new Response("a POST here takes only application/json", {
					status: 415,
					headers: { "content-type": "text/plain; charset=utf-8" },
				});
