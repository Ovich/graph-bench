// The mandate menu (prototype `MandateMenu`): what the experiment may spend and has spent, and the project's cap it counts
// toward (node-replay#D17), read-only; the agent changes a budget with `gbench experiment --budget`, the person's words.
// Agreed with w1 (#33060): mounted in the comparison detail's ExperimentHeader and on the overview's node cells.
import type { ExperimentState, ProjectSpending } from "@graph-bench/contracts";
import { budgetOf, dollarsOf } from "../lib/amount-words";
import { useExperimentsInstance } from "./instance-context";
import "./experiments-overview.css";

/** The menu's lines, worked out from the experiment and the project's spend; pure, for the tests. */
export function mandateLinesOf(
	experiment: Pick<ExperimentState, "mandate" | "spent">,
	spending: ProjectSpending | undefined,
): { label: string; value: string; title?: string }[] {
	const budget = experiment.mandate?.budget;
	return [
		{
			label: "budget",
			value: budget === undefined ? "none set" : budgetOf(budget),
			...(experiment.mandate?.why ? { title: experiment.mandate.why } : {}),
		},
		{ label: "spent", value: dollarsOf(experiment.spent) },
		...(budget !== undefined
			? [
					{
						label: "left",
						value: dollarsOf(Math.max(0, budget - experiment.spent)),
					},
				]
			: []),
		spending
			? {
					label: "project cap",
					value: `${dollarsOf(spending.spent.total)} of ${budgetOf(spending.cap.dollars)}`,
					title: `set with “${spending.cap.ok}”; ${dollarsOf(spending.left)} left`,
				}
			: {
					label: "project cap",
					value: "none set",
					title:
						"nothing paid is sent until the person sets one: gbench budget",
				},
		{ label: "asks you", value: "on keep · past the budget" },
	];
}

export function MandateMenu(props: {
	experiment: Pick<ExperimentState, "mandate" | "spent">;
	/** The comparison it is shown beside, when it is (the header's). */
	comparison?: number;
}) {
	const instance = useExperimentsInstance();
	const { experiment } = props;
	const budget = experiment.mandate?.budget;
	const lines = mandateLinesOf(experiment, instance?.spending);
	return (
		<details className="xo-dd" data-component="MandateMenu">
			<summary
				title="what the experiment may spend: the agent asks the person to change it"
				aria-label="mandate"
			>
				{budget === undefined
					? "no mandate"
					: `${dollarsOf(experiment.spent)} of ${budgetOf(budget)} mandate`}{" "}
				<span aria-hidden="true">▾</span>
			</summary>
			<div className="xo-dd-b">
				{lines.map((line) => (
					<div key={line.label} title={line.title}>
						<span className="faint">{line.label}</span>
						<span>{line.value}</span>
					</div>
				))}
			</div>
		</details>
	);
}
