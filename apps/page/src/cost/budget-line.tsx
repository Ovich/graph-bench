// The project's budget in the frame's top-right corner, one place only (sequential-testing#D16): spent of the cap in one
// quiet line, its tone and words near and over the cap; at 390 px the spend alone. Its tip: where the spend went, what is
// left and held now, the cap and the command that changes it. The frame draws it inside the page's one tip.
import {
	budgetLineWordsOf,
	type ProjectSpending,
	spendKeptWordsOf,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { budgetOf, dollarsOf } from "../lib/amount-words";
import "./budget-line.css";

/** What the corner says: with no cap set nothing paid was ever sent, so the spend is $0.00. */
export function budgetCornerWordsOf(spending: ProjectSpending | undefined) {
	return budgetLineWordsOf({
		spent: spending?.spent.total ?? 0,
		cap: spending?.cap.dollars,
	});
}

/** The corner's classes: its tone near and over the cap. */
export function budgetLineClassOf(spending: ProjectSpending | undefined) {
	const { state } = budgetCornerWordsOf(spending);
	return state === "near" || state === "over"
		? `budget-line ${state}`
		: "budget-line";
}

/** The corner's line: long words wide, short ones at 390 px; tone and words alike, never colour alone. */
export function BudgetWords(props: { spending: ProjectSpending | undefined }) {
	const { words, narrow } = budgetCornerWordsOf(props.spending);
	return (
		<>
			<span className="budget-long">{words}</span>
			<span className="budget-short">{narrow}</span>
		</>
	);
}

/** A value with its smaller line under it. */
const withAside = (value: string, aside: string) => (
	<>
		{value}
		<small className="budget-aside">{aside}</small>
	</>
);

/** The budget's tip: spent so far and where it went, left, held now by running sends, the cap; the commands. */
export function budgetTipOf(spending: ProjectSpending | undefined): {
	title: string;
	rows: [string, ReactNode][];
	says: string[];
	how: ReactNode;
	commands: string[];
} {
	const commands = ["gbench budget"];
	const how = (
		<>
			to change the cap: <code>gbench budget 10 --ok "…"</code>
		</>
	);
	if (!spending)
		return {
			title: "Budget",
			rows: [
				["spent so far", dollarsOf(0)],
				["left", "no cap set"],
				["held now", `${dollarsOf(0)}: nothing running`],
				["cap", "none set"],
			],
			says: ["No cap set: nothing paid is sent until you set one."],
			how,
			commands,
		};
	const { spent, cap, held } = spending;
	const over = spent.total - cap.dollars;
	const { state } = budgetCornerWordsOf(spending);
	const says = {
		over: ["Over the cap: nothing paid is sent until it is raised."],
		near: [
			`Near the cap: ${Math.round((spent.total / cap.dollars) * 100)}% spent.`,
		],
		under: [],
		"no cap": [],
	}[state];
	return {
		title: "Budget",
		rows: [
			[
				"spent so far",
				withAside(
					dollarsOf(spent.total),
					`experiments ${dollarsOf(spent.experiments)} · labs ${dollarsOf(spent.labs)} · recordings ${dollarsOf(spent.recordings)} · ${spendKeptWordsOf(spending)}`,
				),
			],
			[
				"left",
				over > 0
					? `none: ${dollarsOf(over)} over the cap`
					: dollarsOf(spending.left),
			],
			[
				"held now",
				held
					? `${dollarsOf(held)} by running sends`
					: `${dollarsOf(0)}: nothing running`,
			],
			[
				"cap",
				withAside(
					budgetOf(cap.dollars),
					`set in the person's words: "${cap.ok}"`,
				),
			],
		],
		says,
		how,
		commands,
	};
}
