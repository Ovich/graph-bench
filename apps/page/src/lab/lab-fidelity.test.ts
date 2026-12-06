import { expect, test } from "bun:test";
import { labFidelityOf } from "./lab-fidelity";

const call = {
	from: "call",
	address: "g/r1/0001",
	graphId: "g",
	node: "n",
	n: 1,
} as const;

test("a lab is exact only from an exact call", () => {
	expect(labFidelityOf({ source: call })).toBe("exact");
	expect(
		labFidelityOf({ source: call, note: "approximate: request not captured" }),
	).toBe("approximate");
	expect(labFidelityOf({ source: { from: "new" } })).toBe("approximate");
});
