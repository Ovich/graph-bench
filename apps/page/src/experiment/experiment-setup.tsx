// What an experiment is made of, to look at: its cases on either side and its questions, as each set of them had them. The
// agent's file says it; nothing here is set from the page.
import type {
	CountedCases,
	ExperimentState,
	HeldRubric,
	SetupCase,
	SetupView,
} from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { dollarsOf } from "../lib/amount-words";
import { DataGrid } from "../lib/data-grid";
import { isNotThere, ReadProblem } from "../lib/read-problem";
import { useRetriedRead } from "../lib/use-read-json";
import { Crumbs } from "./experiment-page";
import { experimentAddressOf } from "./experiment-places";
import { QuestionGrid } from "./question-grid";
import { Tag } from "./verdict-parts";
import "./experiment-setup.css";

const setupPathOf = (n: number) => `/api/experiments/${n}/setup`;

export function ExperimentSetupScreen(props: {
	experiment: number;
	/** Opened on its questions, as this set of them had them. */
	rubric?: number;
	/** Opened on its questions, as they are in force. */
	isAtQuestions?: boolean;
	liveSeq: number;
	onAddress: (address: string) => void;
}) {
	const { experiment } = props;
	const { reading, retry } = useRetriedRead<SetupView>(
		setupPathOf(experiment),
		props.liveSeq,
	);
	if (!reading)
		return (
			<section className="xp xw" data-component="ExperimentSetup">
				<div className="xw-page">
					<div className="xw-note" data-testid="setup-loading">
						Reading exp:{experiment}…
					</div>
				</div>
			</section>
		);
	if ("problem" in reading)
		return (
			<ReadProblem
				testId="setup-problem"
				what={`exp:${experiment}`}
				problem={reading.problem}
				onRetry={retry}
				{...(isNotThere(reading.problem)
					? {
							next: "There is no such experiment.",
						}
					: {})}
			/>
		);
	return (
		<ExperimentSetup
			view={reading.value}
			rubric={props.rubric}
			isAtQuestions={props.isAtQuestions}
			onAddress={props.onAddress}
		/>
	);
}

export function ExperimentSetup(props: {
	view: SetupView;
	rubric?: number;
	isAtQuestions?: boolean;
	onAddress: (address: string) => void;
}) {
	const { view, onAddress } = props;
	const { experiment } = view;
	return (
		<section
			className="xp xw"
			data-component="ExperimentSetup"
			data-testid="experiment-setup"
		>
			<Crumbs
				steps={[
					{ name: "Experiments", onGo: () => onAddress("") },
					{
						name: experiment.question,
						onGo: () =>
							onAddress(experimentAddressOf({ experiment: experiment.n })),
					},
					{ name: "Cases and questions" },
				]}
			/>
			<div className="xw-page">
				<div className="xw-wrap">
					<SetupCases view={view} />
					<SetupQuestions
						rubrics={experiment.rubrics}
						rubric={props.rubric}
						isAtQuestions={props.isAtQuestions}
					/>
				</div>
			</div>
		</section>
	);
}

function Figure(props: {
	value: React.ReactNode;
	words: React.ReactNode;
	title?: string;
}) {
	return (
		<div className="xw-figure" title={props.title}>
			<b className={props.value === 0 ? "muted" : undefined}>{props.value}</b>
			<span>{props.words}</span>
		</div>
	);
}

/** One side's cases, and the conversations they come from when fewer. */
const SideFigure = (props: { side: CountedCases; words: string }) => {
	const { count, threads } = props.side;
	return (
		<Figure
			value={count}
			words={`${props.words}${threads < count ? ` · ${threads} ${threads === 1 ? "conversation" : "conversations"}` : ""}`}
		/>
	);
};

const SIDES = [
	{ set: "tuning", name: "Worked on" },
	{ set: "test", name: "Held back" },
] as const;

function SetupCases({ view }: { view: SetupView }) {
	const { cases, disputed = [], spent } = view.experiment;
	return (
		<div className="xw-step" data-component="SetupCases">
			<h2>Cases</h2>
			<div className="xw-figures">
				{cases && <SideFigure side={cases.tuning} words="worked on" />}
				{cases?.test && <SideFigure side={cases.test} words="held back" />}
				<Figure value={view.recordings} words="recorded runs" />
				<Figure value={dollarsOf(spent)} words="spent" />
			</div>
			{view.cases.length > 0 && (
				<DataGrid
					component="SetupCaseGrid"
					label="cases"
					columns={[
						{
							key: "case",
							head: "Case",
							givesWay: 1,
							least: 80,
							cell: ({ name }: SetupCase) => <code>{name}</code>,
						},
						{
							key: "calls",
							head: "Calls",
							holds: "num",
							cell: ({ calls }: SetupCase) => calls,
						},
						{
							key: "disputed",
							cell: ({ name }: SetupCase) =>
								disputed.includes(name) && (
									<Tag tone="wait" title="it is unclear what is right here">
										disputed
									</Tag>
								),
						},
					]}
					groups={SIDES.flatMap(({ set, name }) => {
						const rows = view.cases.filter((each) => each.set === set);
						return rows.length ? [{ name, rows }] : [];
					})}
					keyOf={({ name }) => name}
				/>
			)}
		</div>
	);
}

/** The questions in force, or as an earlier set had them. */
function SetupQuestions(props: {
	rubrics: ExperimentState["rubrics"];
	rubric?: number;
	isAtQuestions?: boolean;
}) {
	const { rubrics, isAtQuestions } = props;
	const [numbered, setNumbered] = useState(props.rubric);
	const place = useRef<HTMLDivElement>(null);
	useEffect(() => {
		setNumbered(props.rubric);
		if (props.rubric || isAtQuestions)
			place.current?.scrollIntoView({ block: "start" });
	}, [props.rubric, isAtQuestions]);
	const shown = rubrics.find(({ n }) => n === numbered) ?? rubrics.at(-1);
	if (!shown) return null;
	const heldFrom = ({ n, at }: HeldRubric) =>
		`${n === rubrics.length ? "in force" : "held"} from ${new Date(at).toLocaleString("sv-SE").slice(0, 16)}`;
	return (
		<div className="xw-step" data-component="SetupQuestions" ref={place}>
			<h2>
				Questions
				{rubrics.length > 1 &&
					rubrics.map((each) => (
						<button
							key={each.n}
							type="button"
							className="xw-nth"
							aria-pressed={each === shown}
							title={heldFrom(each)}
							onClick={() => setNumbered(each.n)}
						>
							{each.n}
						</button>
					))}
			</h2>
			<QuestionGrid questions={shown.criteria} />
		</div>
	);
}
