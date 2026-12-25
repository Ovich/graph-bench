// The budget at the top right (node-replay#D17): none set said so; spent of it; the split on hover; all spent, in red.
import { expect, test } from "bun:test";
import type { ProjectSpending } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { SpendingCapLine, spendingTitleOf } from "./spending-cap-line";

const spending = (spent: number, dollars = 5): ProjectSpending => ({
	cap: {
		dollars,
		ok: "five dollars, no more",
		at: "2026-12-18T12:00:00.000Z",
		since: "2026-12-18T12:00:00.000Z",
	},
	spent: {
		total: spent,
		experiments: spent / 2,
		labs: spent / 2,
		recordings: 0,
	},
	left: Math.max(0, dollars - spent),
});

test("no cap: said so; a cap: spent of it, the split and the person's words on hover; none left: full", () => {
	expect(renderToStaticMarkup(<SpendingCapLine />)).toContain("No budget");
	const html = renderToStaticMarkup(
		<SpendingCapLine spending={spending(1.25)} />,
	);
	expect(html).toContain(">$1.25 of $5.00<");
	expect(spendingTitleOf(spending(1.25))).toContain(
		"Experiments $0.63 · labs $0.63 · recordings $0.00",
	);
	expect(spendingTitleOf(spending(1.25))).toContain("five dollars, no more");
	expect(spendingTitleOf(spending(1.25))).not.toContain("before this budget");
	expect(spendingTitleOf({ ...spending(1.25), before: 0.00004 })).toContain(
		"Experiments cost < $0.0001 more before this budget was set: in their own cost, not in this one.",
	);
	expect(
		renderToStaticMarkup(<SpendingCapLine spending={spending(0, 0)} />),
	).toContain("budget spent");
});

// its tip on focus is the page's to show: components-gate.spec.ts (D1-3)
test("round 2: the budget's split is reached by the keyboard, its words the pointer's too", () => {
	const html = renderToStaticMarkup(
		<SpendingCapLine spending={spending(1.25)} />,
	);
	expect(html).toContain('tabindex="0"');
	expect(html).toContain('title="Spent $1.25 of');
});

test("the split says what became of the spend on a purge: kept, or counted from nothing after purge --all", () => {
	expect(spendingTitleOf(spending(1.25))).toContain(
		"$3.75 left, kept after purges.",
	);
	expect(
		spendingTitleOf({
			...spending(0),
			countedFrom: "2026-12-22T21:30:00.000Z",
		}),
	).toContain("$5.00 left, counted from $0 since purge --all.");
});
