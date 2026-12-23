// Projects with their experiments, a line each: what it asks, its best version so far, what got better or worse on it. The
// same list stands on the index, with every project, and on a project's own page, with its own, there with those drafted
// and not started first, each pressed open to its setup steps.
import {
	confirmationsLeftWordsOf,
	type ExperimentLine,
	type ExperimentSetup,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { budgetOf, dollarsOf } from "../lib/amount-words";
import { DataGrid, type GridColumn, type GridRow } from "../lib/data-grid";
import { CriterionName } from "./criterion-name";
import { ExperimentInterval, IntervalHead } from "./interval-graph";
import { SetupGoal, SetupProgress, SetupSteps } from "./setup-steps";
import { StageTrack } from "./stage";
import { lastWordsOf } from "./verdict-figures";
import "./project-list.css";

interface ListedProject {
	key: string;
	/** A heading over its experiments; none where the page is the project's own. */
	name?: ReactNode;
	budget?: { spent: number; dollars: number };
	/** Said at the end of its line. */
	aside?: ReactNode;
	experiments: readonly ExperimentLine[];
	/** Drafted or checked by `start --dry-run`, not started: above its experiments. */
	setups?: readonly ExperimentSetup[];
}

/** What is spent of a project's budget, as a bar and in dollars. */
function BudgetBar({ spent, dollars }: NonNullable<ListedProject["budget"]>) {
	const share = dollars > 0 ? Math.min(1, spent / dollars) : 1;
	return (
		<span className="pl-budget" title="Spent of the project's budget">
			<span className="pl-bar">
				<i style={{ width: `${share * 100}%` }} />
			</span>
			{dollarsOf(spent)} of {budgetOf(dollars)}
		</span>
	);
}

/** The stage a running experiment's row says in place of its results: what is under way, what stopped it, or judge files
 * waiting for the judging agent once its line gave up on them (V5-9), as bare gbench and its page say them. */
export const listedStageOf = ({
	doing,
	phase,
	stage,
}: Pick<ExperimentLine, "doing" | "phase" | "stage">) =>
	stage && phase === "running" && (doing || stage.halt || stage.waiting)
		? stage
		: undefined;

/** How far what is under way is, alone; at rest, what its best version is better and worse on, and the held-back
 * confirmations `finish` may still make, as `show exp:N` says them (sequential-testing #D19, P6). */
function Results(line: ExperimentLine) {
	const { best, phase, confirmationsLeft } = line;
	const stage = listedStageOf(line);
	if (stage) return <StageTrack stage={stage} />;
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
			{confirmationsLeft !== undefined && (
				<span className="pl-confirmations">
					{confirmationsLeftWordsOf(confirmationsLeft)}
				</span>
			)}
		</>
	);
}

type Line =
	| (ExperimentLine & { kind: "experiment"; project: string })
	| { kind: "setup"; project: string; setup: ExperimentSetup };

/** A column, with what it shows of an experiment and of one not started; nothing where it says nothing of the latter. */
type ListColumn = Omit<GridColumn<Line>, "cell"> & {
	cell: (line: ExperimentLine) => ReactNode;
	setupCell?: (setup: ExperimentSetup) => ReactNode;
};

/** The experiments list's columns, in their order. */
export const experimentLineColumns = (now: number): ListColumn[] => [
	{
		key: "question",
		head: "Experiment",
		givesWay: 2,
		least: 120,
		most: 560,
		isTwoLines: true,
		// its number before what it asks, as the CLI names it: two asking the same are told apart (W-12)
		cell: ({ n, question, phase }) => (
			<span className={`dg-words${phase === "running" ? "" : " pl-ended"}`}>
				<span className="pl-n">exp:{n}</span> {question}
			</span>
		),
		setupCell: (setup) => <SetupGoal setup={setup} />,
	},
	{
		key: "best",
		head: "Best",
		title: "Best version so far",
		width: 64,
		cell: ({ best }) => best && <code>{best.version}</code>,
	},
	// sequential-testing #D22, §8 decision 20: the main question's Confidence interval, its words, graph and result word;
	// with too little room the Results go to their least first, then it gives way with the question
	{
		key: "chart",
		head: <IntervalHead />,
		givesWay: 2,
		least: 240,
		most: 360,
		// as wide with no result yet as with one: nothing moves when it comes (nothing-moves)
		room: 360,
		cell: ({ main }) =>
			main ? (
				<ExperimentInterval main={main} />
			) : (
				<span className="pl-none">no result yet</span>
			),
	},
	{
		key: "results",
		head: "Results",
		fills: true,
		// a running stage's widest words (judging's pace, a count stalled, W-3) over two lines beside its track, in
		// the row's height: at 1536 the question gives way, the row never grows (W-6, nothing-moves)
		least: 400,
		most: 480,
		cell: Results,
		setupCell: (setup) => <SetupProgress setup={setup} />,
	},
	{
		key: "at",
		head: "Last",
		holds: "num",
		width: 84,
		cell: ({ at }) => <span className="pl-ended">{lastWordsOf(at, now)}</span>,
		setupCell: ({ at }) => (
			<span className="pl-ended">{lastWordsOf(at, now)}</span>
		),
	},
	{
		key: "ended",
		width: 80,
		cell: ({ ended }) => <span className="pl-ended">{ended}</span>,
	},
];

const columns = (now: number): GridColumn<Line>[] =>
	experimentLineColumns(now).map(({ cell, setupCell, ...column }) => ({
		...column,
		cell: (line) =>
			line.kind === "setup" ? setupCell?.(line.setup) : cell(line),
	}));

export function ProjectList(props: {
	projects: readonly ListedProject[];
	/** What opening an experiment's line does. */
	rowOf: (project: string, experiment: number) => GridRow;
	now?: number;
}) {
	const now = props.now ?? Date.now();
	return (
		<DataGrid
			component="ProjectList"
			label="experiments"
			columns={columns(now)}
			groups={props.projects.map(
				({ key, name, budget, aside, experiments, setups = [] }) => ({
					name:
						name === undefined ? undefined : (
							<span className="pl-project">
								<b>{name}</b>
								{budget && <BudgetBar {...budget} />}
								{aside && <span className="pl-aside">{aside}</span>}
							</span>
						),
					rows: [
						...setups.map(
							(setup): Line => ({ kind: "setup", project: key, setup }),
						),
						...experiments.map(
							(each): Line => ({ ...each, kind: "experiment", project: key }),
						),
					],
				}),
			)}
			keyOf={(line) =>
				line.kind === "setup"
					? `${line.project}/${line.setup.file}`
					: `${line.project}/${line.n}`
			}
			rowOf={(line) =>
				line.kind === "setup"
					? {
							component: "ExperimentLine",
							testId: "setup-line",
							more: <SetupSteps setup={line.setup} now={now} />,
						}
					: {
							component: "ExperimentLine",
							testId: `experiment-line-${line.n}`,
							...props.rowOf(line.project, line.n),
						}
			}
		/>
	);
}
