// A graph as LangGraph draws it: the definition kept is answered at once, and the graph's server asked beside it, by the
// machinery, whether it still draws it so; one that changed is kept there, and the feed moves.

import type { AskedOf } from "./answered-here";
import type { PageAnswers } from "./answers";

export function graphRoutes(
	{ records, forPage }: PageAnswers,
	{ handOn }: Pick<AskedOf, "handOn">,
) {
	const isServed = (graphId: string): boolean =>
		records.now
			.bench()
			?.servers.some(
				({ up, graphs }) =>
					up && graphs.some(({ graph_id }) => graph_id === graphId),
			) ?? false;
	return {
		// `?xray=0` draws each subgraph as one node; the default draws its insides (calls#D36). A run asks for its own by `at`.
		"/api/graphs/:graphId/structure": (
			request: Bun.BunRequest<string>,
			server: Bun.Server<undefined>,
		) =>
			forPage(({ params, url }: Bun.BunRequest<string>) => {
				const { graphId = "" } = params;
				const asked = new URL(url).searchParams;
				const at = asked.get("at") ?? undefined;
				const kept = records.structures.at(graphId, {
					xray: asked.get("xray") !== "0",
					at,
				});
				if (!kept) return handOn(request, server);
				// its caller's leaving ends nothing: it is asked for whoever looks next
				if (!at && isServed(graphId))
					void handOn(new Request(url), server).then(({ body }) =>
						body?.cancel(),
					);
				return Response.json({ ...kept, from: "records" });
			})(request, server),
	};
}
