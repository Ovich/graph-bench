// The project's spending cap in the rail (node-replay#D17): what is spent of it, a bar, and where it went on hover;
// none set, said so, since nothing paid goes until the person sets one.
import { dollarsText, type ProjectSpending } from "@graph-bench/contracts";
import "./spending-cap-line.css";

/** The split on hover: experiments, scratch replays, labs, recordings, and the person's words. */
export function spendingTitleOf(spending: ProjectSpending): string {
	const { spent, cap } = spending;
	return [
		`spent ${dollarsText(spent.total)} of the project's ${dollarsText(cap.dollars)} cap · ${dollarsText(spending.left)} left`,
		`experiments ${dollarsText(spent.experiments)} · scratch replays ${dollarsText(spent.scratch)} · labs ${dollarsText(spent.labs)} · recordings ${dollarsText(spent.recordings)}`,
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
				title="nothing paid is sent until the person sets a cap: gbench budget"
			>
				no spending cap
			</div>
		);
	const share =
		spending.cap.dollars > 0
			? Math.min(1, spending.spent.total / spending.cap.dollars)
			: 1;
	return (
		<div
			className={`rail-cap${spending.left <= 0 ? " full" : ""}`}
			data-component="SpendingCap"
			title={spendingTitleOf(spending)}
		>
			<span className="rail-cap-words">
				{dollarsText(spending.spent.total)}{" "}
				<span className="faint">of {dollarsText(spending.cap.dollars)}</span>
			</span>
			<span className="rail-cap-bar">
				<i style={{ width: `${Math.round(share * 100)}%` }} />
			</span>
		</div>
	);
}
