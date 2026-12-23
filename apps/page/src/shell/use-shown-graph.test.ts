import { expect, test } from "bun:test";
import type { AgentServerState } from "@graph-bench/contracts";
import { isRunReading, isStructureAsked, notDrawnOf } from "./use-shown-graph";

const server = {
	url: "http://localhost:2024",
	graphs: [],
} as unknown as AgentServerState;

test("V2-5: a graph's structure is asked of its server only while it is up: never a failed request on a page whose server is down", () => {
	expect(isStructureAsked(server, { state: "up" })).toBe(true);
	expect(isStructureAsked(server, { state: "cant-reach" })).toBe(false);
	expect(isStructureAsked(server, { state: "not-attached" })).toBe(false);
	expect(isStructureAsked(undefined, { state: "up" })).toBe(false);
});

test("V2-27: a run named that the newest list does not hold is read, never 'no run yet', until its own read answers", () => {
	const newest = Array.from({ length: 20 }, (_, at) => `r${24 - at}`);
	// the list read for r24, r2 asked since: its own read not answered yet
	expect(
		isRunReading({
			isShown: false,
			runsRead: true,
			listed: newest,
			askedRun: "r2",
			runReadFor: "r24",
		}),
	).toBe(true);
	// its read answered with nothing: no run
	expect(
		isRunReading({
			isShown: false,
			runsRead: true,
			listed: newest,
			askedRun: "r2",
			runReadFor: "r2",
		}),
	).toBe(false);
});

test("L-9: a graph whose server is attached and not up says why it is not drawn, never 'drawing…' forever", () => {
	const down = {
		url: "http://localhost:8123",
		graphs: [],
	} as unknown as AgentServerState;
	expect(
		notDrawnOf({
			isStateRead: true,
			server: down,
			shownGraph: { state: "cant-reach" },
		}),
	).toBe("The graph is drawn once its server answers.");
	expect(
		notDrawnOf({ isStateRead: true, server: undefined, shownGraph: undefined }),
	).toBe("The graph is drawn once its server is attached.");
	expect(
		notDrawnOf({
			isStateRead: true,
			server: down,
			shownGraph: { state: "up" },
		}),
	).toBeUndefined();
	expect(
		notDrawnOf({
			isStateRead: true,
			server: down,
			shownGraph: { state: "up" },
			structureProblem: "503",
		}),
	).toBe("The graph's structure can't be read now: 503.");
	// the state not read yet: nothing said
	expect(
		notDrawnOf({
			isStateRead: false,
			server: undefined,
			shownGraph: undefined,
		}),
	).toBeUndefined();
});
