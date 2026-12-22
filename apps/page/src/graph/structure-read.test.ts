import { afterEach, expect, test } from "bun:test";
import { readStructure } from "./use-graph-view";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

/** A bench answering the structure route with these responses in turn, each request counted. */
function benchAnswering(...answers: Array<() => Response>) {
	const asked: string[] = [];
	globalThis.fetch = (async (path: string) => {
		asked.push(path);
		return (answers[asked.length - 1] ?? (answers.at(-1) as () => Response))();
	}) as unknown as typeof fetch;
	return asked;
}
const drawing = { nodes: [{ id: "agent" }], edges: [] };

test("a 502 is asked again once, quietly: the second answer is drawn (D1-6)", async () => {
	const asked = benchAnswering(
		() => new Response("g's server did not answer", { status: 502 }),
		() => Response.json(drawing),
	);
	expect(await readStructure("g", 1, 0)).toEqual(drawing);
	expect(asked).toEqual([
		"/api/graphs/g/structure?xray=1",
		"/api/graphs/g/structure?xray=1",
	]);
});

test("a second 502 is said; a 404 is said at once, never asked again (D1-6)", async () => {
	const twice = benchAnswering(
		() => new Response("g's server did not answer", { status: 502 }),
	);
	expect(await readStructure("g", 0, 0)).toEqual({
		problem: "g's server did not answer",
	});
	expect(twice).toHaveLength(2);
	const missing = benchAnswering(
		() => new Response("no graph g", { status: 404 }),
	);
	expect(await readStructure("g", 0, 0)).toEqual({ problem: "no graph g" });
	expect(missing).toHaveLength(1);
});
