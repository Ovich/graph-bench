// Every route of the hub and the instance answers only the methods it is made for (T118): any other is refused with 405
// and an `Allow:` header, never served as a GET (a POST to `/` once answered the page). HEAD goes with GET, as Bun does.

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

type Routes = Record<string, unknown>;

/** A route given per method (`{ GET, POST }`), not one value for GET (a handler, a page bundle, a response). */
const isPerMethod = (route: unknown): route is Record<string, unknown> =>
	typeof route === "object" &&
	route !== null &&
	!(route instanceof Response) &&
	Object.keys(route).length > 0 &&
	Object.keys(route).every((key) => METHODS.includes(key));

/** A route answering every method alike: a path that is not there (404) is not there for any method. */
export const forAnyMethod = <H>(handler: H): Record<string, H> =>
	Object.fromEntries(METHODS.map((method) => [method, handler]));

/** The routes with each one's other methods refused (405, `Allow:` naming its own). */
export function withOtherMethodsRefused<R extends Routes>(routes: R): R {
	return Object.fromEntries(
		Object.entries(routes).map(([path, route]) => {
			const own = isPerMethod(route) ? route : { GET: route };
			const allowed = Object.keys(own);
			if (allowed.includes("GET") && !allowed.includes("HEAD"))
				allowed.push("HEAD");
			const refuse = () =>
				new Response(`${path} takes ${allowed.join(", ")} only`, {
					status: 405,
					headers: {
						allow: allowed.join(", "),
						"content-type": "text/plain; charset=utf-8",
					},
				});
			const refused = METHODS.filter((method) => !allowed.includes(method));
			return [
				path,
				{
					...Object.fromEntries(refused.map((each) => [each, refuse])),
					...own,
				},
			];
		}),
	) as R;
}
