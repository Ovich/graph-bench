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
		scratch: 0,
		labs: spent / 2,
		recordings: 0,
	},
	left: Math.max(0, dollars - spent),
});

test("no cap: said so; a cap: spent of it, its bar, the split and the person's words on hover; none left: full", () => {
	expect(renderToStaticMarkup(<SpendingCapLine />)).toContain(
		"no spending cap",
	);
	const html = renderToStaticMarkup(
		<SpendingCapLine spending={spending(1.25)} />,
	);
	expect(html).toContain("$1.25");
	expect(html).toContain("of $5.00");
	expect(html).toContain("width:25%");
	expect(spendingTitleOf(spending(1.25))).toContain(
		"experiments $0.63 · scratch replays $0.00 · labs $0.63 · recordings $0.00",
	);
	expect(spendingTitleOf(spending(1.25))).toContain("five dollars, no more");
	expect(
		renderToStaticMarkup(<SpendingCapLine spending={spending(0, 0)} />),
	).toContain("rail-cap full");
});
