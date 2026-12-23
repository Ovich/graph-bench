// The recorded cases, a line a graph; pressed, its tags whatever their keys, and where its cases came from.
import { expect, test } from "bun:test";
import type { PoolGraph } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { CasePool, PoolDetail, poolLinesOf } from "./case-pool";
import { poolAt } from "./experiment.fixture";

const textOf = (html: string) =>
	html
		.replace(/<[^>]*>/g, " ")
		.replaceAll(/\s+/g, " ")
		.trim();
const graphOf = (graph: string, more: Partial<PoolGraph> = {}): PoolGraph => ({
	graph,
	kept: 3,
	from: { app: 3, server: 0 },
	tags: {},
	stale: 0,
	...more,
});
const detailOf = (more: Partial<PoolGraph>) =>
	textOf(renderToStaticMarkup(<PoolDetail graph={graphOf("a", more)} />));

test("at rest a line says its graph, how many kept, when last, and how many stale only where there are any", () => {
	const html = renderToStaticMarkup(
		<CasePool pool={poolAt(14)} now={Date.parse("2026-12-18T11:00:00.000Z")} />,
	);
	expect(textOf(html)).toEndWith(
		"Graph Recorded Last recorded intake 14 2 min 1 stale application 2 31 min profile_reading 2 31 min",
	);
	// a case recorded simply makes the count grow
	expect(html).not.toContain("pool-grew");
});

test("pressed: every tag with its counts, the most kept first, then where they came from", () => {
	const [intake] = poolAt(14);
	expect(detailOf(intake as PoolGraph)).toBe(
		"stage partial 9 empty 5 full 0 lang en 11 fr 3 turn 1: 10 2: 4 from app 12 · server 2",
	);
	expect(
		detailOf({ from: { app: 0, server: 4, seeded: 2 }, inside: "outer" }),
	).toBe("no tags from server 4 · seeded 2 · inside outer");
});

test("a key with very many values shows its biggest few and how many more", () => {
	const ids = Object.fromEntries(
		Array.from({ length: 300 }, (_, at) => [`id-${at}`, at + 1]),
	);
	const text = detailOf({ tags: { customer: ids } });
	expect(text).toStartWith("customer id-299 300 id-298 299");
	expect(text).toContain("+288 more");
	expect(text).not.toContain("id-287 ");
});

test("a graph that ran inside another stands under it, once, whatever the records say of it", () => {
	const linesOf = (...pool: PoolGraph[]) =>
		poolLinesOf(pool).map(
			({ graph, isNested }) => `${isNested ? "> " : ""}${graph.graph}`,
		);
	expect(
		linesOf(
			graphOf("none", { kept: 0 }),
			graphOf("small", { kept: 1 }),
			graphOf("inner", { kept: 2, inside: "outer" }),
			graphOf("deep", { kept: 9, inside: "inner" }),
			graphOf("outer", { kept: 5 }),
			graphOf("orphan", { kept: 4, inside: "not served" }),
		),
	).toEqual(["outer", "> inner", "> deep", "orphan", "small", "none"]);
	// inside each other, or itself: each still there
	expect(
		linesOf(
			graphOf("a", { inside: "b" }),
			graphOf("b", { inside: "a" }),
			graphOf("c", { inside: "c" }),
		),
	).toEqual(["a", "> b", "c"]);
});
