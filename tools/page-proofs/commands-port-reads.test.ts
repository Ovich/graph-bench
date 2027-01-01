// The machinery's own port answers no page read (page-apart#D1, #D3): the page's thread does, from the records. What it keeps
// is the commands' routes, a lab's Run, a calibration label and a graph drawn by its server. It stands here, by the list of the
// page's routes: no code of the product reaches the dev tooling.
import { afterAll, expect, test } from "bun:test";
import { folderWith } from "../../apps/gbench/src/calls/capture-fixture-files";
import { serveMachinery } from "../../apps/gbench/src/instance/machinery-server";
import { PAGE_ROUTES } from "./page-addresses";

const { records, folder } = folderWith();
const server = serveMachinery({
	folder,
	secret: "s",
	verbContext: {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
	},
	onStopAsked: () => {},
});
afterAll(() => {
	server.stop(true);
	records.close();
});

const askedAt = (route: string) =>
	fetch(`http://127.0.0.1:${server.port}${route.replace(/:\w+/g, "1")}`, {
		signal: AbortSignal.timeout(5_000),
	});

/** Its own by another method than a read's: refused as such, with the one it takes. */
const ACTS = ["/api/labs/:name/run", "/api/experiments/:n/calibration"];
const DRAWN_BY_ITS_SERVER = "/api/graphs/:graphId/structure";

test("every address the page reads is not found here", async () => {
	const reads = PAGE_ROUTES.filter(
		(route) => !ACTS.includes(route) && route !== DRAWN_BY_ITS_SERVER,
	);
	expect(reads).toContain("/api/state");
	expect(reads).toContain("/api/live");
	expect(reads.length).toBeGreaterThan(20);
	for (const route of reads) {
		const answer = await askedAt(route);
		expect([route, answer.status, await answer.text()]).toEqual([
			route,
			404,
			"not found",
		]);
	}
	for (const route of ACTS) {
		const { status, headers } = await askedAt(route);
		expect([route, status, headers.get("allow")]).toEqual([route, 405, "POST"]);
	}
	expect(await (await askedAt(DRAWN_BY_ITS_SERVER)).text()).toContain(
		"no graph",
	);
});
