// The Experiments overview (node-replay T10, the prototype's atlas at depth 0): the graphs' nodes experimented on as a
// strip, every comparison on one time axis per node, then a cell per node, two a row: its experiments, each criterion's
// line, its comparisons with a chip per criterion. Read-only; a comparison opens its detail (w1's T11).
import type {
	ExperimentsOverview,
	OverviewComparison,
	OverviewExperiment,
	OverviewNode,
} from "@graph-bench/contracts";
import { Fragment, useState } from "react";
import { ReadProblem } from "../lib/read-problem";
import { useRetriedRead } from "../lib/use-read-json";
import { comparisonAddressOf, wizardAddressOf } from "./experiment-places";
import { OVERVIEW_PATH } from "./experiment-timeline";
import { MandateMenu } from "./mandate-menu";
import {
	axisDotsOf,
	axisEndsOf,
	axisSpanOf,
	chipColumnsOf,
	clockOf,
	comparedWordsOf,
	criterionLinesOf,
	dayOf,
	lastJudgedOf,
	linePointsOf,
	verdictFigureOf,
	verdictMarkOf,
	verdictRangeOf,
} from "./overview-figures";
import { RubricLine } from "./rubric-line";
import { Tag } from "./verdict-parts";
import "./experiments-overview.css";

/** Comparisons a cell shows of an experiment before "+N earlier": fewer when the node has several experiments. */
const SHOWN_ONE = 8;
const SHOWN_SEVERAL = 3;

const isLive = (experiment: OverviewExperiment) =>
	experiment.phase !== "ended" && experiment.phase !== "draft";

export function ExperimentsOverviewScreen(props: {
	liveSeq: number;
	onLab: (address: string) => void;
}) {
	const { reading, retry } = useRetriedRead<ExperimentsOverview>(
		OVERVIEW_PATH,
		props.liveSeq,
	);
	if (!reading)
		return (
			<OverviewNote testId="overview-loading">
				Reading the experiments…
			</OverviewNote>
		);
	if ("problem" in reading)
		return (
			<ReadProblem
				testId="overview-problem"
				what="The experiments"
				problem={reading.problem}
				onRetry={retry}
			/>
		);
	return <OverviewView overview={reading.value} onLab={props.onLab} />;
}

function OverviewNote(props: { testId: string; children: React.ReactNode }) {
	return (
		<div className="xo">
			<div className="xo-note faint" data-testid={props.testId}>
				{props.children}
			</div>
		</div>
	);
}

export function OverviewView(props: {
	overview: ExperimentsOverview;
	onLab: (address: string) => void;
}) {
	const { overview } = props;
	const { draft } = overview;
	return (
		<div
			className="xo"
			data-component="Overview"
			data-testid="experiments-screen"
		>
			{draft && (
				<button
					type="button"
					className="xo-draft"
					data-testid="overview-draft"
					onClick={() => props.onLab(wizardAddressOf(draft.n))}
				>
					<Tag tone="acc">draft</Tag>
					<code>exp:{draft.n}</code>
					<span className="xo-draft-q">{draft.question}</span>
					<span className="faint">
						{draft.open ? `at step ${draft.open}` : "set up"} · start wizard ›
					</span>
				</button>
			)}
			{overview.nodes.length === 0 ? (
				<NoExperiment draft={Boolean(draft)} />
			) : (
				<>
					<GraphStrip nodes={overview.nodes} />
					<MainChart overview={overview} />
					<div className="xo-cgrid">
						{overview.nodes.map((node) => (
							<NodeCell
								key={`${node.graph}/${node.node}`}
								node={node}
								onLab={props.onLab}
							/>
						))}
					</div>
				</>
			)}
		</div>
	);
}

function NoExperiment(props: { draft: boolean }) {
	return (
		<div className="xo-empty" data-testid="overview-empty">
			<b title="an experiment replays one node's recorded inputs on two versions of your code, judged blind; your agent sets it up step by step, with your ok on each">
				{props.draft ? "No cases yet" : "No experiments yet"}
			</b>
			{/* GP1 GUI-18: the next step in words; how the agent goes about it stays in the tooltip */}
			<span className="faint" data-testid="overview-next-step">
				{props.draft
					? "Open the draft to see the step it waits on."
					: "Ask your agent to set one up."}
			</span>
		</div>
	);
}

/** The graphs and their nodes experimented on; a node scrolls to its cell. */
function GraphStrip(props: { nodes: OverviewNode[] }) {
	const graphs = [...new Set(props.nodes.map((node) => node.graph))];
	return (
		<nav className="xo-gstrip" data-component="GraphStrip" aria-label="nodes">
			{graphs.map((graph) => (
				<span className="xo-gs" key={graph}>
					<span className="xo-gs-g">{graph}</span>
					{props.nodes
						.filter((node) => node.graph === graph)
						.map((node, index) => (
							<span key={node.node} className="xo-gs-step">
								{index > 0 && <span className="xo-gs-e">→</span>}
								<a
									href={`#cell-${node.graph}-${node.node}`}
									className={`xo-gs-n${node.experiments.some(isLive) ? " run" : ""}`}
									onClick={(event) => {
										event.preventDefault();
										document
											.getElementById(`cell-${node.graph}-${node.node}`)
											?.scrollIntoView({ block: "start", behavior: "smooth" });
									}}
								>
									{node.node}
								</a>
							</span>
						))}
				</span>
			))}
		</nav>
	);
}

/** Every node's comparisons on one time axis; a guardrail breached is red, several close together one dot with their count. */
function MainChart(props: { overview: ExperimentsOverview }) {
	const span = axisSpanOf(props.overview);
	const compared = props.overview.nodes.some((node) =>
		node.experiments.some((each) => each.comparisons.length),
	);
	// nothing to place on the axis yet: the cells say "no comparison yet"
	if (!compared) return null;
	const [from, to] = axisEndsOf(span);
	return (
		<div className="xo-mainchart" data-component="MainChart">
			<div className="xo-mc-axis">
				<span />
				<span>{from}</span>
				<span className="end">{to}</span>
			</div>
			{props.overview.nodes.map((node) => (
				<div className="xo-mc-row" key={`${node.graph}/${node.node}`}>
					<code>{node.node}</code>
					<div className="xo-tl">
						<span className="xo-tl-line" />
						{axisDotsOf(node, span).map((dot) => (
							<i
								key={dot.comparisons[0]?.n}
								style={{ left: `${dot.left.toFixed(1)}%` }}
								className={`${dot.breached ? "breach" : "held"}${dot.comparisons.length > 1 ? " n" : ""}`}
								title={dot.comparisons
									.map(
										(each) =>
											`compare:${each.n} · ${dayOf(each.at)} ${clockOf(each.at)}`,
									)
									.join("\n")}
							>
								{dot.comparisons.length > 1 ? dot.comparisons.length : ""}
							</i>
						))}
					</div>
				</div>
			))}
		</div>
	);
}

function NodeCell(props: {
	node: OverviewNode;
	onLab: (address: string) => void;
}) {
	const { node } = props;
	const comparisons = node.experiments.flatMap((each) => each.comparisons);
	const kept = comparisons.filter((each) => each.kept).length;
	const live = node.experiments.find(isLive);
	const mandated = live ?? node.experiments.find((each) => each.budget);
	const lines = criterionLinesOf(node);
	const shown = node.experiments.length > 1 ? SHOWN_SEVERAL : SHOWN_ONE;
	return (
		<section
			className="xo-ncell"
			id={`cell-${node.graph}-${node.node}`}
			data-component="NodeCell"
			data-testid={`node-cell-${node.node}`}
		>
			<div className="xo-nc-head">
				<code>{node.node}</code>
				<span className="faint">{node.graph}</span>
				{live && (
					<span className="xo-nc-live">
						<Tag tone="wait">
							<span className="xo-dot xo-dot-starting" />
							{live.phase}
						</Tag>
					</span>
				)}
			</div>
			<div className="xo-nc-stats">
				<span>
					{node.experiments.length} experiment
					{node.experiments.length === 1 ? "" : "s"}
				</span>
				<span>
					{comparisons.length} comparison{comparisons.length === 1 ? "" : "s"}
				</span>
				<span>{kept} kept</span>
				{mandated && (
					<MandateMenu
						experiment={{
							spent: mandated.spent,
							...(mandated.budget === undefined
								? {}
								: { mandate: { budget: mandated.budget } }),
						}}
					/>
				)}
			</div>
			{lines.length > 0 && (
				<div className="xo-spk">
					{lines.map((line) => {
						const last = lastJudgedOf(line.verdicts);
						const mark = last ? verdictMarkOf(last) : undefined;
						return (
							<div className="xo-spk-row" key={line.criterion}>
								<span className="xo-sp-l">
									{line.criterion}{" "}
									<span className="xo-mk" title={GRADER_TITLES[line.grader]}>
										{GRADER_MARKS[line.grader]}
									</span>
								</span>
								<svg
									viewBox="0 0 100 26"
									preserveAspectRatio="none"
									aria-hidden
								>
									<line
										vectorEffect="non-scaling-stroke"
										x1="0"
										x2="100"
										y1="13"
										y2="13"
									/>
									<polyline
										vectorEffect="non-scaling-stroke"
										points={linePointsOf(line.verdicts)}
									/>
								</svg>
								<span
									className={`num ${mark?.tone ?? ""}`}
									title={last ? verdictRangeOf(last) : undefined}
								>
									{last ? verdictFigureOf(last) : ""} {mark?.mark ?? ""}
								</span>
							</div>
						);
					})}
				</div>
			)}
			<div className="xo-cmps">
				{node.experiments.map((experiment) => (
					<ExperimentRows
						key={experiment.n}
						experiment={experiment}
						shown={shown}
						onLab={props.onLab}
					/>
				))}
			</div>
		</section>
	);
}

/** Kept, replaced by a newer comparison, still judging, or nothing to say (GP1 GUI-15: a replaced one is never "judging"). */
function ComparisonMark(props: { comparison: OverviewComparison }) {
	const { kept, supersededBy, judged } = props.comparison;
	if (kept)
		return (
			<span className="xo-f-dec ok" title={kept.reason}>
				kept
			</span>
		);
	if (supersededBy !== undefined)
		return (
			<span
				className="xo-f-dec old"
				title={`compare:${supersededBy} replaced it: the same versions and cases, judged again`}
			>
				superseded
			</span>
		);
	if (judged) return <span />;
	return <span className="xo-f-dec run">judging</span>;
}

const GRADER_MARKS = { single: "S", pairwise: "P", programmatic: "D" } as const;
const GRADER_TITLES = {
	single: "LLM · single",
	pairwise: "LLM · pairwise",
	programmatic: "deterministic",
} as const;

function ExperimentRows(props: {
	experiment: OverviewExperiment;
	shown: number;
	onLab: (address: string) => void;
}) {
	const { experiment } = props;
	const [all, setAll] = useState(false);
	const earlier = experiment.comparisons.length - props.shown;
	const comparisons = all
		? experiment.comparisons
		: experiment.comparisons.slice(0, props.shown);
	// newest first, each rubric under the comparisons it judged; one older than those shown waits with them
	const byRubric = [...(experiment.rubrics ?? [undefined])]
		.reverse()
		.map((rubric) => ({
			rubric,
			held: comparisons.filter((each) => !rubric || each.rubric === rubric.n),
		}))
		.filter(({ held }, at) => held.length > 0 || at === 0);
	return (
		<>
			<div className="xo-xrow" title={experiment.question}>
				<code>{experiment.address}</code>
				<span>{experiment.question}</span>
				{experiment.phase === "draft" && (
					<button
						type="button"
						className="xo-link"
						onClick={() => props.onLab(wizardAddressOf(experiment.n))}
					>
						draft · start wizard ›
					</button>
				)}
				{experiment.phase === "ended" && <Tag>ended</Tag>}
			</div>
			{experiment.comparisons.length === 0 && experiment.phase !== "draft" && (
				// GP1 GUI-15: its samples and setup are a click away, before any comparison
				<button
					type="button"
					className="xo-link xo-setup"
					data-testid={`experiment-setup-${experiment.n}`}
					onClick={() => props.onLab(wizardAddressOf(experiment.n))}
				>
					no comparison yet · its setup ›
				</button>
			)}
			{experiment.proposal && <RubricLine rubric={experiment.proposal} />}
			{byRubric.map(({ rubric, held }) => (
				<Fragment key={rubric?.n ?? 0}>
					<ColumnHeads columns={chipColumnsOf(held)} />
					{held.map((comparison) => (
						<ComparisonRow
							key={comparison.n}
							experiment={experiment.n}
							comparison={comparison}
							columns={chipColumnsOf(held)}
							onLab={props.onLab}
						/>
					))}
					{rubric && <RubricLine rubric={rubric} />}
				</Fragment>
			))}
			{earlier > 0 && (
				<button
					type="button"
					className="xo-more"
					aria-expanded={all}
					onClick={() => setAll(!all)}
				>
					{all ? "fewer" : `+${earlier} earlier`}
				</button>
			)}
		</>
	);
}

function ColumnHeads({ columns }: { columns: string[] }) {
	if (!columns.length) return null;
	return (
		<div className="xo-mxh" aria-hidden>
			<span />
			<span />
			<span />
			<span className="xo-mx">
				{columns.map((column) => (
					<span key={column} title={column}>
						{column.length > 12 ? `${column.slice(0, 11)}…` : column}
					</span>
				))}
			</span>
			<span />
		</div>
	);
}

function ComparisonRow(props: {
	experiment: number;
	comparison: OverviewComparison;
	columns: string[];
	onLab: (address: string) => void;
}) {
	const { comparison } = props;
	return (
		<button
			type="button"
			className="xo-crow2"
			data-testid={`comparison-row-${comparison.n}`}
			onClick={() =>
				props.onLab(comparisonAddressOf(props.experiment, comparison.n))
			}
		>
			<span className="faint">{dayOf(comparison.at)}</span>
			<code>compare:{comparison.n}</code>
			<span className="soft">{comparedWordsOf(comparison)}</span>
			<span className="xo-mx">
				{props.columns.map((column) => {
					const verdict = comparison.verdicts.find(
						(each) => each.criterion === column,
					);
					// not judged yet: an empty slot, the row's "judging" says why
					if (!verdict || verdict.standing === "not judged yet")
						return <span key={column} className="xo-g0" />;
					const { mark, tone } = verdictMarkOf(verdict);
					return (
						<span
							key={column}
							className={`xo-g ${tone}`}
							title={`${column} · ${verdictRangeOf(verdict)}`}
						>
							{mark}
						</span>
					);
				})}
			</span>
			<ComparisonMark comparison={comparison} />
		</button>
	);
}
