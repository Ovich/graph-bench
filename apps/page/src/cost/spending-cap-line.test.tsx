// The cap in the rail (node-replay#D17): none set said so; spent of the cap with its bar; the split on hover; full in red.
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

test("no cap: said so; a cap: spent of it, its bar, the split and the person's words on hover; none left: full", () => {
	expect(renderToStaticMarkup(<SpendingCapLine />)).toContain("No budget");
	const html = renderToStaticMarkup(
		<SpendingCapLine spending={spending(1.25)} />,
	);
	expect(html).toContain("$1.25");
	expect(html).toContain("of $5.00");
	expect(html).toContain("width:25%");
	expect(spendingTitleOf(spending(1.25))).toContain(
		"experiments $0.63 · labs $0.63 · recordings $0.00",
	);
	expect(spendingTitleOf(spending(1.25))).toContain("five dollars, no more");
	expect(
		renderToStaticMarkup(<SpendingCapLine spending={spending(0, 0)} />),
	).toContain("rail-cap full");
});

test("T121: the spend beside the budget says it is kept after purges", () => {
	const html = renderToStaticMarkup(
		<SpendingCapLine spending={spending(1.25)} />,
	);
	expect(html).toContain("kept after purges");
	expect(spendingTitleOf(spending(1.25))).toContain(
		"spent so far, kept after purges",
	);
});

// its tip on focus is the page's to show: components-gate.spec.ts (D1-3)
test("round 2: the budget's split is reached by the keyboard, its words the pointer's too", () => {
	const html = renderToStaticMarkup(
		<SpendingCapLine spending={spending(1.25)} />,
	);
	expect(html).toContain('tabindex="0"');
	expect(html).toContain('title="spent $1.25 of');
});

test("final-walk: after purge --all reset the spend, the line says it counts from $0 since; otherwise kept after purges", () => {
	const reset = { ...spending(0), countedFrom: "2026-12-22T21:30:00.000Z" };
	const html = renderToStaticMarkup(<SpendingCapLine spending={reset} />);
	expect(html).toContain("of $5.00 · counted from $0 since purge --all");
	expect(html).not.toContain("· kept after purges");
	expect(
		renderToStaticMarkup(<SpendingCapLine spending={spending(1.25)} />),
	).toContain("of $5.00 · kept after purges</span>");
	expect(spendingTitleOf(spending(0))).toContain(
		"purge --all counts it from nothing again",
	);
});
