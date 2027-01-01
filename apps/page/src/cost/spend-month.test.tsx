// A month of spending: a line a day, its bar beside the dearest day's, what each sort of work cost where there are several.
import { expect, test } from "bun:test";
import type { SpendMonth } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { Month } from "./spend-month";

const work = (kind: "experiment" | "lab" | "run", dollars: number) => ({
	kind,
	name: `a ${kind}`,
	what: "what it was",
	dollars,
	log: [{ at: "2026-12-29T10:00:00.000Z", what: "v1 · 3 replays", dollars }],
});
const spent: SpendMonth = {
	month: "2026-12",
	months: ["2026-11", "2026-12"],
	dollars: 15,
	days: [
		{
			day: new Date(2026, 11, 29).toISOString(),
			dollars: 12,
			works: [work("experiment", 11), work("lab", 1)],
		},
		{
			day: new Date(2026, 11, 27).toISOString(),
			dollars: 3,
			works: [work("run", 3)],
		},
	],
};
const shown = (given: SpendMonth) =>
	renderToStaticMarkup(<Month spent={given} onMonth={() => undefined} />);

test("the days beside each other, and the month's sum", () => {
	const page = shown(spent);
	expect(page).toMatch(/December 2026.*\$15\.00/);
	expect(page).toMatch(/Tue 29 Dec.*width:100%.*Sun 27 Dec.*width:25%/);
});

test("what each sort cost, where a day has several", () => {
	const page = shown(spent);
	expect(page).toContain("Experiments <b>$11.00</b>");
	expect(page).toContain("Labs <b>$1.00</b>");
	expect(page).not.toContain("Runs <b>");
});

test("the arrows lead from the first month spent in to the one under way", () => {
	expect(shown(spent)).toMatch(/title="November 2026"/);
	expect(shown(spent).match(/disabled=""/g)).toHaveLength(1);
	expect(shown({ ...spent, months: ["2026-12"], days: [] })).toContain(
		"nothing spent",
	);
});
