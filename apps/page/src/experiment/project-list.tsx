// A project's experiments, one flat list: those drafted and not started first, then every one, newest first. A line says
// its state, its number, its goal, what it came to, its size and when something last came in; its versions and how far it
// is are on its own page, which its line opens; a draft has no page, its line says it all (runs-cases-waves#D24).
import {
	decisionWords,
	type ExperimentSetup,
	noneWordsOf,
	type OverviewExperiment,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { countOf } from "../lib/amount-words";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { experimentAddressOf } from "./experiment-places";
import { workIn } from "./now-doing";
import { lastWordsOf } from "./verdict-figures";
import { casesWordsOf } from "./version-list";
import "./project-list.css";

type StateWord = "draft" | "running" | "idle" | "finished";

type Line =
	| { kind: "experiment"; experiment: OverviewExperiment }
	| { kind: "draft"; setup: ExperimentSetup };

/** What a draft waits for; ready, that word alone (T123 V2-21: results, not sentences). */
const DRAFT_NEXT: Record<ExperimentSetup["done"], string> = {
	1: "next: write its rubric",
	2: "next: the person's yes to a budget",
	3: "ready",
};

/** A draft's goal once written, else its file and that the goal is not. */
const DraftGoal = ({ goal, file }: ExperimentSetup) =>
	goal ?? (
		<>
			<code>{file}</code> <span className="pl-quiet">· goal not written</span>
		</>
	);

/** Finished, or whether something is under way on it: one another experiment took the place of is idle. */
const stateOf = (experiment: OverviewExperiment): StateWord =>
	experiment.ended === "finished"
		? experiment.ended
		: workIn(experiment)
			? "running"
			: "idle";

const StateMark = ({ word }: { word: StateWord }) => (
	<span className={`pl-state ${word}`}>
		<i aria-hidden="true" />
		{word}
	</span>
);

/** On how many of its questions its best version is better, or that it is confirmed; and on how many it is worse. */
function Outcome({ experiment }: { experiment: OverviewExperiment }) {
	const { best, phase, questions } = experiment;
	if (!best)
		return (
			<span className="pl-quiet">
				{questions.length === 0
					? noneWordsOf("rubric", phase)
					: phase === "ended"
						? "nothing better"
						: "nothing better yet"}
			</span>
		);
	const count = (standing: "better" | "worse") =>
		best.results.filter((each) => each.standing === standing).length;
	const [better, worse] = [count("better"), count("worse")];
	const isConfirmed = best.decided === "confirmed" || better + worse === 0;
	const said = best.results
		.map(({ standing, criterion }) => `${standing}: ${criterion}`)
		.join(", ");
	return (
		<span title={said || undefined}>
			{isConfirmed ? (
				<>
					<span className="better">▲</span> confirmed
				</>
			) : (
				better > 0 && (
					<>
						<span className="better">▲</span> better on {better} of{" "}
						{countOf(questions.length, "criterion", "criteria")}
					</>
				)
			)}
			{!isConfirmed && best.decided && ` · ${decisionWords(best.decided)}`}
			{(isConfirmed || better > 0) && worse > 0 && ", "}
			{worse > 0 && (
				<>
					<span className="worse">▼</span> worse on {worse}
				</>
			)}
		</span>
	);
}

/** `9 of 10 cases · 4 criteria`: its cases as its head counts them, its criteria once it has some: that it has none is its
 * outcome. */
const sizeWords = (experiment: OverviewExperiment) => {
	const { length } = experiment.questions;
	const cases = casesWordsOf(experiment);
	return length
		? `${cases} · ${countOf(length, "criterion", "criteria")}`
		: cases;
};

/** A column, with what it shows of an experiment and of a draft. */
type ListColumn = Omit<GridColumn<Line>, "cell"> & {
	cell: (experiment: OverviewExperiment) => ReactNode;
	draftCell?: (setup: ExperimentSetup) => ReactNode;
};

const listColumns = (now: number): ListColumn[] => [
	{
		key: "state",
		head: "State",
		width: 110,
		cell: (experiment) => <StateMark word={stateOf(experiment)} />,
		draftCell: () => <StateMark word="draft" />,
	},
	{
		key: "n",
		isKey: true,
		width: 70,
		// two asking the same are told apart by it, as the CLI names them (W-12)
		cell: ({ n }) => <code>exp:{n}</code>,
	},
	{
		key: "goal",
		head: "Experiment",
		fills: true,
		least: 200,
		cell: ({ question }) => question,
		draftCell: (setup) => <DraftGoal {...setup} />,
	},
	{
		key: "outcome",
		head: "Outcome",
		givesWay: 2,
		width: 290,
		least: 120,
		cell: (experiment) => <Outcome experiment={experiment} />,
		draftCell: ({ done }) => DRAFT_NEXT[done],
	},
	{
		key: "size",
		head: "Size",
		givesWay: 1,
		width: 180,
		least: 80,
		cell: (experiment) => (
			<span className="pl-quiet">{sizeWords(experiment)}</span>
		),
		draftCell: ({ questions }) => (
			<span className="pl-quiet">
				{countOf(questions.of, "criterion", "criteria")}
			</span>
		),
	},
	{
		key: "at",
		head: "Last",
		holds: "num",
		width: 90,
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

/** A line's key is its experiment's address, or its draft's file: the keyboard finds it again by it. */
const keyOf = (line: Line) =>
	line.kind === "draft"
		? line.setup.file
		: experimentAddressOf({ experiment: line.experiment.n });

export function ProjectList(props: {
	experiments: readonly OverviewExperiment[];
	/** Drafted, not started. */
	setups?: readonly ExperimentSetup[];
	onExperiment: (experiment: OverviewExperiment) => void;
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
					? { testId: "setup-line" }
					: {
							testId: `experiment-line-${line.experiment.n}`,
							onOpen: () => props.onExperiment(line.experiment),
						}),
			})}
		/>
	);
}
