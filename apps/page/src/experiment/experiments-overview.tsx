// The Experiments overview (node-replay T10, the prototype's atlas at depth 0): the graphs' nodes experimented on as a
// strip, every comparison on one time axis per node, then a cell per node, two a row: its experiments, each criterion's
// line, its comparisons with a chip per criterion. Read-only; a comparison opens its detail (w1's T11).
import type {
	Decision as DecisionRecord,
	ExperimentsOverview,
	OverviewComparison,
	OverviewExperiment,
	OverviewNode,
} from "@graph-bench/contracts";
import { type CSSProperties, Fragment, useState } from "react";
import { ReadProblem } from "../lib/read-problem";
import { useRetriedRead } from "../lib/use-read-json";
import {
	comparisonAddressOf,
	OVERVIEW_PATH,
	wizardAddressOf,
} from "./experiment-places";
import { MandateMenu } from "./mandate-menu";
import {
	axisDotsOf,
	axisEndsOf,
	axisSpanOf,
	type CriterionLine,
	chipColumnsOf,
	clockOf,
	comparedWordsOf,
	criterionLinesOf,
	dayOf,
	linePointsOf,
	verdictFigureOf,
	verdictMarkOf,
	verdictRangeOf,
} from "./overview-figures";
import { RubricLine } from "./rubric-line";
import { SetTag, Tag } from "./verdict-parts";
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
	const kept = node.experiments
		.flatMap((each) => each.versions)
		.filter((each) => each.kept).length;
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
					{lines.map((line) => (
						<TrendRow key={line.criterion} line={line} />
					))}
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

/** One criterion over the versions: its trend from two of them up, and the figure of the version it names. */
function TrendRow({ line }: { line: CriterionLine }) {
	const { criterion, grader, points, version } = line;
	const at = points.findIndex((each) => each.version === version);
	const verdict = points[at]?.verdict;
	const { mark, tone } = verdict ? verdictMarkOf(verdict) : { mark: "–" };
	const drawn = linePointsOf(points.map((each) => each.verdict));
	return (
		<div className="xo-spk-row">
			<span className="xo-sp-l">
				{criterion}{" "}
				<span className="xo-mk" title={GRADER_TITLES[grader]}>
					{GRADER_MARKS[grader]}
				</span>
			</span>
			<span
				title={points
					.map((each) => `${each.version} ${verdictRangeOf(each.verdict)}`)
					.join("\n")}
			>
				{points.length > 1 && (
					<svg viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden>
						<line x1="0" x2="100" y1="13" y2="13" />
						<polyline points={drawn.join(" ")} />
						{verdict && <path d={`M${drawn[at]}h0`} />}
					</svg>
				)}
			</span>
			<span className="faint">{version}</span>
			<span
				className={`num ${tone ?? ""}`}
				title={verdict && verdictRangeOf(verdict)}
			>
				{verdict && verdictFigureOf(verdict)} {mark}
			</span>
		</div>
	);
}

const DECIDED: Record<DecisionRecord["kind"], { words: string; tone: string }> =
	{
		keep: { words: "kept", tone: "ok" },
		confirmed: { words: "confirmed", tone: "ok" },
		"not confirmed": { words: "not confirmed", tone: "err" },
		drop: { words: "dropped", tone: "run" },
		continue: { words: "continue", tone: "run" },
	};

/** The decision that rests on it, replaced by a newer comparison, still judging, or nothing to say (GP1 GUI-15: a replaced one is never "judging"). */
function ComparisonMark(props: { comparison: OverviewComparison }) {
	const { decided, supersededBy, judged } = props.comparison;
	if (decided) {
		const { words, tone } = DECIDED[decided.kind];
		const said = decided.words ? `\nthe person: ${decided.words}` : "";
		return (
			<span className={`xo-f-dec ${tone}`} title={`${decided.reason}${said}`}>
				{words}
			</span>
		);
	}
	if (supersededBy !== undefined)
		return (
			<span
				className="xo-f-dec old"
				title={`compare:${supersededBy} replaced it: the same versions and cases, judged again`}
			>
				superseded
			</span>
		);
	return judged ? null : <span className="xo-f-dec run">judging</span>;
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
	// newest first, each rubric the heading of the comparisons it judged; one older than those shown waits with them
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
			{experiment.proposal && (
				<RubricLine
					rubric={experiment.proposal}
					before={experiment.rubrics?.at(-1)}
				/>
			)}
			{byRubric.map(({ rubric, held }) => (
				<Fragment key={rubric?.n ?? 0}>
					{rubric && (
						<RubricLine
							rubric={rubric}
							turnedDown={experiment.turnedDown?.filter(
								({ n }) => n === rubric.n,
							)}
						/>
					)}
					<div className="xo-grp" style={marksColumns(chipColumnsOf(held))}>
						<ColumnHeads columns={chipColumnsOf(held)} after={3} />
						{held.map((comparison) => (
							<ComparisonRow
								key={comparison.n}
								experiment={experiment.n}
								comparison={comparison}
								columns={chipColumnsOf(held)}
								onLab={props.onLab}
							/>
						))}
					</div>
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

/** The criteria's names over their marks, as wide as the row has room for; `after` so many columns of the row. */
export const ColumnHeads = (props: { columns: string[]; after: number }) =>
	props.columns.length > 0 && (
		<div className="xo-mxh" aria-hidden>
			<span style={{ gridColumn: `span ${props.after}` }} />
			{props.columns.map((column) => (
				<span key={column} title={column}>
					{column}
				</span>
			))}
		</div>
	);

/** The grid's columns a criterion's marks stand in: as wide as its name where there is room. */
export const marksColumns = (columns: string[]) =>
	({
		"--marks": columns.length
			? `repeat(${columns.length}, minmax(28px, max-content))`
			: undefined,
	}) as CSSProperties;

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
			<span className="xo-end">
				{comparison.failsNow && (
					<span className="xo-f-dec err" title={comparison.failsNow.join("\n")}>
						{comparison.failsNow.length} fail now
					</span>
				)}
				{comparison.verdicts.some((each) => each.olderRules) && (
					<span className="xo-f-dec old">older rules</span>
				)}
				<SetTag set={comparison.set} />
				<ComparisonMark comparison={comparison} />
			</span>
		</button>
	);
}
