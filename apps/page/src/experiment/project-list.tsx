// Projects with their experiments, a line each: what it asks, its best version so far, what got better or worse on it. The
// same list stands on the index, with every project, and on a project's own page, with its own.
import type { ExperimentLine } from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { budgetOf, dollarsOf } from "../lib/amount-words";
import { DataGrid, type GridColumn, type GridRow } from "../lib/data-grid";
import { lastWordsOf } from "./verdict-figures";
import { LiveDot } from "./verdict-parts";
import "./project-list.css";

export interface ListedProject {
	key: string;
	name: ReactNode;
	budget?: { spent: number; dollars: number };
	/** Said at the end of its band. */
	aside?: ReactNode;
	experiments: readonly ExperimentLine[];
}

/** What is spent of a project's budget, as a bar and in dollars. */
function BudgetBar({ spent, dollars }: NonNullable<ListedProject["budget"]>) {
	const share = dollars > 0 ? Math.min(1, spent / dollars) : 1;
	return (
		<span className="pl-budget" title="spent of the project's budget">
			<span className="pl-bar">
				<i style={{ width: `${share * 100}%` }} />
			</span>
			{dollarsOf(spent)} of {budgetOf(dollars)}
		</span>
	);
}

function Results({ best, phase }: ExperimentLine) {
	if (!best)
		return phase === "ended" ? (
			<span className="pl-none">nothing better</span>
		) : null;
	return best.results.map(({ criterion, standing }) => (
		<span key={criterion} className="pl-result">
			<span className={standing}>{standing === "better" ? "▲" : "▼"}</span>{" "}
			{criterion}
		</span>
	));
}

type Line = ExperimentLine & { project: string };

const columns = (now: number): GridColumn<Line>[] => [
	{
		key: "live",
		width: "30px",
		cell: ({ phase }) => phase === "running" && <LiveDot title="running" />,
	},
	{
		key: "question",
		head: "Experiment",
		width: "minmax(120px, max-content)",
		cell: ({ question, phase }) => (
			<span className={phase === "running" ? undefined : "pl-ended"}>
				{question}
			</span>
		),
	},
	{
		key: "best",
		head: "Best",
		title: "its best version so far",
		cell: ({ best }) => best && <code>{best.version}</code>,
	},
	{
		key: "results",
		head: "Results",
		width: "minmax(0, max-content)",
		cell: Results,
	},
	{
		key: "at",
		head: "Last",
		holds: "num",
		cell: ({ at }) => <span className="pl-ended">{lastWordsOf(at, now)}</span>,
	},
];

export function ProjectList(props: {
	projects: readonly ListedProject[];
	/** What opening an experiment's line does. */
	rowOf: (project: string, experiment: number) => GridRow;
	now?: number;
}) {
	return (
		<DataGrid
			component="ProjectList"
			label="experiments"
			columns={columns(props.now ?? Date.now())}
			groups={props.projects.map(
				({ key, name, budget, aside, experiments }) => ({
					name: (
						<span className="pl-project">
							<b>{name}</b>
							{budget && <BudgetBar {...budget} />}
							{aside && <span className="pl-aside">{aside}</span>}
						</span>
					),
					rows: experiments.map((each) => ({ ...each, project: key })),
				}),
			)}
			keyOf={({ project, n }) => `${project}/${n}`}
			rowOf={({ project, n }) => ({
				testId: `experiment-line-${n}`,
				...props.rowOf(project, n),
			})}
		/>
	);
}
