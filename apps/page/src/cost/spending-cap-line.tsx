// The project's spending cap in the rail (node-replay#D17): what is spent of it, a bar, and where it went on hover;
// none set, said so, since nothing paid goes until the person sets one.
import { type ProjectSpending, spendKeptWordsOf } from "@graph-bench/contracts";
import { budgetOf, dollarsOf } from "../lib/amount-words";
import "./spending-cap-line.css";

/** The split on hover: experiments, labs, recordings, and the person's words. */
export function spendingTitleOf(spending: ProjectSpending): string {
	const { spent, cap } = spending;
	return [
		`spent ${dollarsOf(spent.total)} of the project's ${budgetOf(cap.dollars)} budget · ${dollarsOf(spending.left)} left`,
		"spent so far, kept after purges: a purge never gives spend back, but purge --all counts it from nothing again",
		`experiments ${dollarsOf(spent.experiments)} · labs ${dollarsOf(spent.labs)} · recordings ${dollarsOf(spent.recordings)}`,
		`set in the person's words: "${cap.ok}"`,
	].join("\n");
}

export function SpendingCapLine(props: { spending?: ProjectSpending }) {
	const { spending } = props;
	if (!spending)
		return (
			<div
				className="rail-cap none"
				data-component="SpendingCap"
				title="nothing paid is sent until you give this project a budget"
			>
				No budget
			</div>
		);
	const share =
		spending.cap.dollars > 0
			? Math.min(1, spending.spent.total / spending.cap.dollars)
			: 1;
	return (
		// round 2: its split reached by the keyboard too, said on focus
		<div
			className={`rail-cap${spending.left <= 0 ? " full" : ""} kbd-tip`}
			data-component="SpendingCap"
			title={spendingTitleOf(spending)}
			data-tip={spendingTitleOf(spending)}
			// biome-ignore lint/a11y/noNoninteractiveTabindex: a figure whose detail the keyboard reaches
			tabIndex={0}
		>
			<span className="rail-cap-words">
				Budget {dollarsOf(spending.spent.total)}{" "}
				<span className="faint">
					of {budgetOf(spending.cap.dollars)} · {spendKeptWordsOf(spending)}
				</span>
			</span>
			<span className="rail-cap-bar">
				<i style={{ width: `${Math.round(share * 100)}%` }} />
			</span>
		</div>
	);
}
