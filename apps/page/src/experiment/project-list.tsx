// Projects with their experiments, a line each: what it asks, its best version so far, what got better or worse on it. The
// same list stands on the index, with every project, and on a project's own page, with its own.
import type { ExperimentLine } from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { budgetOf, dollarsOf } from "../lib/amount-words";
import { DataGrid, type GridColumn, type GridRow } from "../lib/data-grid";
import { CriterionName } from "./criterion-name";
import { Progress } from "./progress";
import { lastWordsOf } from "./verdict-figures";
import "./project-list.css";

export interface ListedProject {
	key: string;
	/** A heading over its experiments; none where the page is the project's own. */
	name?: ReactNode;
	budget?: { spent: number; dollars: number };
	/** Said at the end of its line. */
	aside?: ReactNode;
	experiments: readonly ExperimentLine[];
}

/** What is spent of a project's budget, as a bar and in dollars. */
function BudgetBar({ spent, dollars }: NonNullable<ListedProject["budget"]>) {
	const share = dollars > 0 ? Math.min(1, spent / dollars) : 1;
	return (
		<span className="pl-budget" title="Spent, of the project's budget">
			<span className="pl-bar">
				<i style={{ width: `${share * 100}%` }} />
			</span>
			{dollarsOf(spent)} of {budgetOf(dollars)}
		</span>
	);
}

/** How far what is under way is, alone; at rest, what its best version is better and worse on. */
function Results({ best, doing, phase }: ExperimentLine) {
	if (doing)
		return (
			<span title={doing.on}>
				<Progress {...doing} />
			</span>
		);
	if (!best)
		return (
			<span className="pl-none">
				{phase === "ended" ? "nothing better" : "nothing better yet"}
			</span>
		);
	return (
		<>
			{best.results.map(({ criterion, standing, asked }) => (
				<span key={criterion} className="pl-result">
					<span className={standing}>{standing === "better" ? "▲" : "▼"}</span>{" "}
					<CriterionName name={criterion} asked={asked} isInRow />
				</span>
			))}
		</>
	);
}

type Line = ExperimentLine & { project: string };

const columns = (now: number): GridColumn<Line>[] => [
	{
		key: "question",
		head: "Experiment",
		givesWay: 2,
		least: 120,
		most: 560,
		isTwoLines: true,
		cell: ({ question, phase }) => (
			<span className={`dg-words${phase === "running" ? "" : " pl-ended"}`}>
				{question}
			</span>
		),
	},
	{
		key: "best",
		head: "Best",
		title: "Best version so far",
		width: 64,
		cell: ({ best }) => best && <code>{best.version}</code>,
	},
	{
		key: "results",
		head: "Results",
		fills: true,
		least: 230,
		most: 480,
		cell: Results,
	},
	{
		key: "at",
		head: "Last",
		holds: "num",
		width: 84,
		cell: ({ at }) => <span className="pl-ended">{lastWordsOf(at, now)}</span>,
	},
	{
		key: "ended",
		width: 80,
		cell: ({ ended }) => <span className="pl-ended">{ended}</span>,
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
					name:
						name === undefined ? undefined : (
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
