// `GET /api/graphs/:graphId/structure`: a graph drawn by its server, which the page's thread hands on.
import { Discovery } from "../discovery";
import { isSameStructure, type Records } from "../records";
import type { Checkouts } from "./checkouts";

export async function graphStructureResponse(
	records: Records,
	checkouts: Checkouts,
	request: Bun.BunRequest<string>,
): Promise<Response> {
	const graphId = request.params.graphId ?? "";
	// Live from the graph's server (see-graph#D6, #D25), else as last kept; a run asks for its own by `at`.
	// `?xray=0` draws each subgraph as one node; the default draws its insides (calls#D36).
	const asked = new URL(request.url).searchParams;
	const xray = asked.get("xray") !== "0";
	const at = asked.get("at") ?? undefined;
	const kept = records.structures.at(graphId, { xray, at });
	const fromRecords = () => Response.json({ ...kept, from: "records" });
	const served = checkouts
		.contexts()
		.map((each) => Discovery.open(each.records, each));
	const holder =
		served.find((each) => each.graphRow(graphId)?.state === "up") ??
		served.find((each) => each.graphRow(graphId));
	if (kept && (at || holder?.graphRow(graphId)?.state !== "up"))
		return fromRecords();
	const drawing = await Discovery.structure(
		holder ?? (served[0] as (typeof served)[number]),
		graphId,
		{ xray },
	).catch(() => null);
	if (!drawing && kept) return fromRecords();
	if (drawing === undefined)
		return new Response(
			holder ? `no graph server serves ${graphId}` : `no graph ${graphId}`,
			{ status: 404 },
		);
	if (drawing === null)
		return new Response(`${graphId}'s server did not answer`, {
			status: 502,
		});
	const isAsKept = kept && isSameStructure(kept, drawing);
	// changed under a server that never went: kept from now
	if (!isAsKept) void holder?.recordStructures([graphId]);
	return Response.json({
		...drawing,
		from: "server",
		...(isAsKept ? { since: kept.since } : {}),
	});
}
