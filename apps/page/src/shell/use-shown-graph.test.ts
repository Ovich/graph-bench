import { expect, test } from "bun:test";
import type { AgentServerState } from "@graph-bench/contracts";
import { isStructureAsked } from "./use-shown-graph";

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
