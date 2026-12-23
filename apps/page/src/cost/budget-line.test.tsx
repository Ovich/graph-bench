// The budget in the frame's corner (sequential-testing#D16): its words and tone per state, wide and at 390 px; its tip's
// spend split, left, held now, the cap and its command.
import { expect, test } from "bun:test";
import type { ProjectSpending } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { BudgetWords, budgetLineClassOf, budgetTipOf } from "./budget-line";

const spending = (spent: number, held?: number): ProjectSpending => ({
	cap: {
		dollars: 5,
		ok: "five dollars, no more",
		at: "2026-12-18T12:00:00.000Z",
		since: "2026-12-18T12:00:00.000Z",
	},
	spent: {
		total: spent,
		experiments: spent - 0.08,
		labs: 0.05,
		recordings: 0.03,
	},
	left: Math.max(0, 5 - spent),
	...(held === undefined ? {} : { held }),
});

const wordsOf = (shown: ProjectSpending | undefined) =>
	renderToStaticMarkup(<BudgetWords spending={shown} />);

test("words and tone per state: under, near, over, no cap; the short words at 390 px beside the long ones", () => {
	expect(wordsOf(spending(0.38))).toBe(
		'<span class="budget-long">$0.38 of $5.00</span><span class="budget-short">$0.38</span>',
	);
	expect(budgetLineClassOf(spending(0.38))).toBe("budget-line");
	expect(wordsOf(spending(4.12))).toContain(
		"$4.12 of $5.00 · near the cap</span>",
	);
	expect(wordsOf(spending(4.12))).toContain(">$4.12 · near cap</span>");
	expect(budgetLineClassOf(spending(4.12))).toBe("budget-line near");
	expect(wordsOf(spending(5.06))).toContain(
		"$5.06 of $5.00 · over the cap</span>",
	);
	expect(wordsOf(spending(5.06))).toContain(">$5.06 · over cap</span>");
	expect(budgetLineClassOf(spending(5.06))).toBe("budget-line over");
	// no cap set: nothing paid was ever sent
	expect(wordsOf(undefined)).toBe(
		'<span class="budget-long">no cap set</span><span class="budget-short">$0.00 · no cap</span>',
	);
	expect(budgetLineClassOf(undefined)).toBe("budget-line");
});

const tipText = (shown: ProjectSpending | undefined) => {
	const { title, rows, says, how, commands } = budgetTipOf(shown);
	return renderToStaticMarkup(
		<>
			{title}|
			{rows.map(([label, value]) => (
				<span key={label}>
					{label}: {value}|
				</span>
			))}
			{says.join(" ")}|{how}|{commands.join(" ")}
		</>,
	)
		.replace(/<[^>]*>/g, " ")
		.replaceAll("&#x27;", "'")
		.replaceAll("&quot;", '"');
};

test("the tip: spent so far and where, kept after purges; left; held now; the cap in the person's words; the commands", () => {
	const under = tipText(spending(0.38, 0.03));
	for (const said of [
		"Budget|",
		"spent so far: $0.38",
		"experiments $0.30 · labs $0.050 · recordings $0.030 · kept after purges",
		"left: $4.62",
		"held now: $0.030 by running sends",
		'set in the person\'s words: "five dollars, no more"',
		'to change the cap:  gbench budget 10 --ok "…"',
		"|gbench budget",
	])
		expect(under).toContain(said);
	expect(tipText(spending(0.38))).toContain("held now: $0.00: nothing running");
	expect(tipText(spending(4.12))).toContain("Near the cap: 82% spent.");
	const over = tipText(spending(5.06));
	expect(over).toContain("left: none: $0.060 over the cap");
	expect(over).toContain(
		"Over the cap: nothing paid is sent until it is raised.",
	);
	const none = tipText(undefined);
	expect(none).toContain("left: no cap set");
	expect(none).toContain("cap: none set");
	expect(none).toContain("No cap set: nothing paid is sent until you set one.");
});
