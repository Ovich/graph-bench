// The rail's Experiments entry: its count.
import { expect, test } from "bun:test";
import { railDrawn } from "./rail.fixture";

test("the Experiments entry carries how many experiments there are, and no count while there is none", () => {
	expect(railDrawn({ experiments: { count: 3 } })).toMatch(
		/data-testid="experiments-count" title="3 experiments">3</,
	);
	expect(railDrawn({})).not.toContain("experiments-count");
});
