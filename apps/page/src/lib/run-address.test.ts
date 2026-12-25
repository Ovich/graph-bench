import { expect, test } from "bun:test";
import { callOfAddress, runOfAddress, runOfEvent } from "./run-address";

test("an address is read from its end: a graph's id may hold a /", () => {
	const run = { graphId: "shop/intake", name: "r8" };
	expect(runOfAddress("shop/intake/r8")).toEqual(run);
	expect(runOfEvent("shop/intake/r8/client/out/3")).toEqual(run);
	expect(callOfAddress("shop/intake/r8/0003")).toEqual({
		graphId: "shop/intake",
		run: "r8",
		call: "0003",
	});
	expect(runOfAddress("intake/r8")).toEqual({ graphId: "intake", name: "r8" });
});
