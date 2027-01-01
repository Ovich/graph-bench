// The menu's Agent feedback entry: always there, last above the foot, with the count of open notes.
import { expect, test } from "bun:test";
import { railDrawn } from "./rail.fixture";

test("the entry stands last above the foot, its count the open notes', none at 0", () => {
	const html = railDrawn({ feedback: { open: 3 } });
	expect(html).toMatch(/data-testid="feedback-count" title="3 open notes">3</);
	const entries = [
		...html.matchAll(/data-testid="([a-z-]+-entry|sources-line)"/g),
	];
	expect(entries.map(([, name]) => name).slice(-2)).toEqual([
		"feedback-entry",
		"sources-line",
	]);
	for (const state of [{}, null]) {
		expect(railDrawn(state)).toContain("feedback-entry");
		expect(railDrawn(state)).not.toContain("feedback-count");
	}
});
