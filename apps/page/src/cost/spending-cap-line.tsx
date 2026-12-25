// The project's budget, at the right of each screen's top line (node-replay#D17, runs-cases-waves#D21): what is spent of
// it, and where it went on hover; none set, said so, since nothing paid goes until the person sets one.
import { type ProjectSpending, spendKeptWordsOf } from "@graph-bench/contracts";
import { budgetOf, dollarsOf } from "../lib/amount-words";
import { useKeyboardTip } from "../lib/explained";
import "./spending-cap-line.css";

/** The split on hover: experiments, labs, recordings, and the person's words. */
export function spendingTitleOf(spending: ProjectSpending): string {
	const { spent, cap } = spending;
	return [
		`Spent ${dollarsOf(spent.total)} of the project's ${budgetOf(cap.dollars)} budget, ${dollarsOf(spending.left)} left, ${spendKeptWordsOf(spending)}.`,
		`Experiments ${dollarsOf(spent.experiments)} · labs ${dollarsOf(spent.labs)} · recordings ${dollarsOf(spent.recordings)}`,
		...(spending.before
			? [
					`Experiments cost ${dollarsOf(spending.before)} more before this budget was set: in their own cost, not in this one.`,
				]
			: []),
		`Set in the person's words: "${cap.ok}"`,
	].join("\n");
}

export function SpendingCapLine(props: {
	spending?: ProjectSpending | undefined;
}) {
	const { spending } = props;
	if (!spending)
		return (
			<div
				className="budget"
				data-component="SpendingCap"
				title="nothing paid is sent until you give this project a budget"
			>
				No budget
			</div>
		);
	return <SpentOfCap spending={spending} />;
}

function SpentOfCap(props: { spending: ProjectSpending }) {
	const { spending } = props;
	const split = spendingTitleOf(spending);
	// its split reached by the keyboard too, in the tip the criteria's names have (D1-3)
	const { reached, tip } = useKeyboardTip(split);
	return (
		<div
			className={spending.left <= 0 ? "budget spent" : "budget"}
			data-component="SpendingCap"
			title={split}
			{...reached}
			// biome-ignore lint/a11y/noNoninteractiveTabindex: a figure whose detail the keyboard reaches
			tabIndex={0}
		>
			{dollarsOf(spending.spent.total)} of {budgetOf(spending.cap.dollars)}
			{tip}
		</div>
	);
}
