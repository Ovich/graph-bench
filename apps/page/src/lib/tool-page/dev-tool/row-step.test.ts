import { expect, test } from "bun:test";
import { rowStepOf } from "./row-step";

test("arrows and j k move over the rows, other keys do not", () => {
	expect(["ArrowDown", "j"].map(rowStepOf)).toEqual([1, 1]);
	expect(["ArrowUp", "k"].map(rowStepOf)).toEqual([-1, -1]);
	expect(["Enter", "c", "/"].map(rowStepOf)).toEqual([0, 0, 0]);
});
