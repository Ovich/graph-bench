// D1-8, reworked (0.3.0, two motions only): the rail is a menu, and a menu still reading shows nothing new: no words, no
// placeholder bars; its rows appear as they come. The footer keeps its theme switch.
import { expect, test } from "bun:test";
import { railDrawn } from "./rail.fixture";

test("before the state answers, the rail says nothing of reading and draws no placeholder", () => {
	const html = railDrawn(null, { folded: true });
	expect(html).not.toContain("rail-reading");
	expect(html).not.toContain("Reading the bench");
	expect(html).not.toContain("rail-sk");
	for (const claim of ["No budget", "no graph", "no server", "record"])
		expect(html).not.toContain(claim);
	expect(html).toContain('data-testid="runs-entry"');
	expect(html).toContain('data-testid="theme-toggle"');
});
