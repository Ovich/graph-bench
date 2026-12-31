// A graph's drawing, the page's thread's: the kept one at once, its server asked beside it; none kept, the machinery's.
import { expect, test } from "bun:test";
import type { AgentServerState } from "@graph-bench/contracts";
import { benchNow, threadServed } from "./thread.fixture";

const drawn = (...nodes: string[]) => ({
	nodes: nodes.map((id) => ({ id })),
	edges: [],
});
const EARLY = "2026-12-24T08:00:00.000Z";
const LATE = "2026-12-24T12:00:00.000Z";
const server = (up: boolean) =>
	[
		{ url: "http://127.0.0.1:1", up, graphs: [{ graph_id: "agent" }] },
	] as unknown as AgentServerState[];

test("kept, it is answered at once however long its server takes, which is asked beside it while it is up; a run's own is asked of nobody", async () => {
	const { at, folder, records, asked, faults } = await threadServed(
		() => new Promise(() => {}),
	);
	const path = "/api/graphs/agent/structure";
	const read = async (query = "") =>
		(await fetch(`${at}${path}${query}`)).json();
	records.structures.keep(
		"agent",
		{ xray: drawn("a", "a:in"), flat: drawn("a") },
		EARLY,
	);
	records.now.keepBench(benchNow(folder, { servers: server(false) }));
	expect(await read()).toEqual({
		...drawn("a", "a:in"),
		from: "records",
		since: EARLY,
	});
	expect(asked).toEqual([]);
	records.now.keepBench(benchNow(folder, { servers: server(true) }));
	expect(await read("?xray=0")).toEqual({
		...drawn("a"),
		from: "records",
		since: EARLY,
	});
	for (let tries = 0; tries < 100 && !asked.length; tries++)
		await Bun.sleep(20);
	expect(asked).toEqual([`${path}?xray=0`]);
	records.structures.keep(
		"agent",
		{ xray: drawn("b"), flat: drawn("b") },
		LATE,
	);
	expect(await read(`?at=${EARLY}`)).toMatchObject({ since: EARLY });
	expect(await read()).toMatchObject({ since: LATE });
	for (let tries = 0; tries < 100 && asked.length < 2; tries++)
		await Bun.sleep(20);
	expect(asked).toEqual([`${path}?xray=0`, path]);
	expect(faults).toEqual([]);
});

test("none kept, it is handed on", async () => {
	const { at, asked } = await threadServed();
	const answer = await fetch(`${at}/api/graphs/agent/structure`);
	expect(await answer.text()).toBe("the machinery's");
	expect(asked).toEqual(["/api/graphs/agent/structure"]);
});
