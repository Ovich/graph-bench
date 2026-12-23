// A project's experiments, one flat list: those drafted and not started first, then every one, newest first. A line says
// its state, its number, its goal, what it came to, its size and when something last came in; its versions and how far it
// is are on its own page, which any line opens.
import type {
	ExperimentSetup,
	OverviewExperiment,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { countOf } from "../lib/amount-words";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { draftAddressOf, experimentAddressOf } from "./experiment-places";
import { SetupGoal, SetupNext } from "./setup-steps";
import { lastWordsOf } from "./verdict-figures";
import "./project-list.css";

type StateWord = "draft" | "running" | "stopped" | "finished";

type Line =
	| { kind: "experiment"; experiment: OverviewExperiment }
	| { kind: "draft"; setup: ExperimentSetup };

/** Once ended, how; before, whether something is under way on it. */
const stateOf = ({ ended, doing }: OverviewExperiment): StateWord =>
	ended ?? (doing ? "running" : "stopped");

const StateMark = ({ word }: { word: StateWord }) => (
	<span className={`pl-state ${word}`}>
		<i aria-hidden="true" />
		{word}
	</span>
);

/** On how many of its questions its best version is better and worse; a best with neither is one confirmed. */
function Outcome({ experiment }: { experiment: OverviewExperiment }) {
	const { best, phase, questions } = experiment;
	if (!best)
		return (
			<span className="pl-quiet">
				{phase === "ended" ? "nothing better" : "nothing better yet"}
			</span>
		);
	const count = (standing: "better" | "worse") =>
		best.results.filter((each) => each.standing === standing).length;
	const [better, worse] = [count("better"), count("worse")];
	const said = best.results
		.map(({ standing, criterion }) => `${standing}: ${criterion}`)
		.join(", ");
	return (
		<span title={said || undefined}>
			{better > 0 && (
				<>
					<span className="better">▲</span> better on {better} of{" "}
					{countOf(questions.length, "question")}
				</>
			)}
			{better > 0 && worse > 0 && ", "}
			{worse > 0 && (
				<>
					<span className="worse">▼</span> worse on {worse}
				</>
			)}
			{better + worse === 0 && (
				<>
					<span className="better">▲</span> confirmed
				</>
			)}
		</span>
	);
}

const sizeWords = (cases: number | undefined, questions: number) =>
	[
		cases !== undefined && countOf(cases, "case"),
		countOf(questions, "question"),
	]
		.filter(Boolean)
		.join(" · ");

/** A column, with what it shows of an experiment and of a draft. */
type ListColumn = Omit<GridColumn<Line>, "cell"> & {
	cell: (experiment: OverviewExperiment) => ReactNode;
	draftCell?: (setup: ExperimentSetup) => ReactNode;
};

const listColumns = (now: number): ListColumn[] => [
	{
		key: "state",
		head: "State",
		cell: (experiment) => <StateMark word={stateOf(experiment)} />,
		draftCell: () => <StateMark word="draft" />,
	},
	{
		key: "n",
		isKey: true,
		// two asking the same are told apart by it, as the CLI names them (W-12)
		cell: ({ n }) => <code>exp:{n}</code>,
	},
	{
		key: "goal",
		head: "Experiment",
		fills: true,
		least: 200,
		cell: ({ question }) => question,
		draftCell: (setup) => <SetupGoal setup={setup} />,
	},
	{
		key: "outcome",
		head: "Outcome",
		givesWay: 2,
		least: 120,
		cell: (experiment) => <Outcome experiment={experiment} />,
		draftCell: (setup) => <SetupNext setup={setup} />,
	},
	{
		key: "size",
		head: "Size",
		givesWay: 1,
		least: 80,
		cell: ({ cases, questions }) => (
			<span className="pl-quiet">{sizeWords(cases, questions.length)}</span>
		),
		draftCell: ({ checked, questions }) => (
			<span className="pl-quiet">
				{sizeWords(checked?.chosen, questions.of)}
			</span>
		),
	},
	{
		key: "at",
		head: "Last",
		holds: "num",
		width: 84,
		cell: ({ at }) => <span className="pl-quiet">{lastWordsOf(at, now)}</span>,
		draftCell: ({ at }) => (
			<span className="pl-quiet">{lastWordsOf(at, now)}</span>
		),
	},
];

const columns = (now: number): GridColumn<Line>[] =>
	listColumns(now).map(({ cell, draftCell, ...column }) => ({
		...column,
		cell: (line) =>
			line.kind === "draft" ? draftCell?.(line.setup) : cell(line.experiment),
	}));

/** A line's key is its experiment's or its draft's address: the keyboard finds it again by it. */
const keyOf = (line: Line) =>
	line.kind === "draft"
		? draftAddressOf(line.setup.file)
		: experimentAddressOf({ experiment: line.experiment.n });

export function ProjectList(props: {
	experiments: readonly OverviewExperiment[];
	/** Drafted or checked by `start --dry-run`, not started. */
	setups?: readonly ExperimentSetup[];
	onExperiment: (experiment: OverviewExperiment) => void;
	onDraft: (setup: ExperimentSetup) => void;
	now?: number;
}) {
	const { experiments, setups = [], now = Date.now() } = props;
	return (
		<DataGrid
			component="ProjectList"
			label="experiments"
			columns={columns(now)}
			groups={[
				{
					rows: [
						...setups.map((setup): Line => ({ kind: "draft", setup })),
						...experiments.map(
							(experiment): Line => ({ kind: "experiment", experiment }),
						),
					],
				},
			]}
			keyOf={keyOf}
			rowOf={(line) => ({
				component: "ExperimentLine",
				...(line.kind === "draft"
					? { testId: "setup-line", onOpen: () => props.onDraft(line.setup) }
					: {
							testId: `experiment-line-${line.experiment.n}`,
							onOpen: () => props.onExperiment(line.experiment),
						}),
			})}
		/>
	);
}
