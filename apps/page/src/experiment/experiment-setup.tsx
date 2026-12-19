// What an experiment is made of, to look at: its cases, its versions, its questions. The agent's file says it; nothing here
// is set from the page.
import type {
	CountedCases,
	ExperimentState,
	HeldRubric,
	SetupVersion,
	SetupView,
	VersionServing,
	VersionServingState,
} from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { dollarsOf } from "../lib/amount-words";
import { isNotThere, ReadProblem } from "../lib/read-problem";
import { useRetriedRead } from "../lib/use-read-json";
import { DiffSummary } from "./code-diff";
import { useExperimentsInstance } from "./instance-context";
import { RubricTable } from "./rubric-table";
import { Tag } from "./verdict-parts";
import "./experiment-setup.css";

const setupPathOf = (n: number) => `/api/experiments/${n}/setup`;

/** `starting 12 s`, `ready`, `not serving`, `missing: its worktree is gone`. */
export function servingWordsOf(
	serving: VersionServing | undefined,
	now: number,
): string {
	if (!serving || serving.state === "stopped") return "not serving";
	if (serving.state === "missing") return "missing: its worktree is gone";
	if (serving.state === "ready") return "ready";
	const since = serving.since ? Date.parse(serving.since) : now;
	return `starting ${Math.max(0, Math.round((now - since) / 1000))} s`;
}

export function ExperimentSetupScreen(props: {
	experiment: number;
	/** Opened on its questions, as this set of them had them. */
	rubric?: number;
	liveSeq: number;
}) {
	const { experiment } = props;
	const { reading, retry } = useRetriedRead<SetupView>(
		setupPathOf(experiment),
		props.liveSeq,
	);
	if (!reading)
		return (
			<section className="xw" data-component="ExperimentSetup">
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
							next: "There is no such experiment: open one from the experiments overview.",
						}
					: {})}
			/>
		);
	return <ExperimentSetup view={reading.value} rubric={props.rubric} />;
}

export function ExperimentSetup(props: { view: SetupView; rubric?: number }) {
	const { view } = props;
	const { experiment } = view;
	return (
		<section
			className="xw"
			data-component="ExperimentSetup"
			data-testid="experiment-setup"
		>
			<div className="xw-pg-h">
				<b>{experiment.question}</b>
				{view.node && (
					<span className="soft">
						{view.node.name} · {view.node.graph}
					</span>
				)}
				<code className="faint">{experiment.address}</code>
				{experiment.phase === "ended" && <Tag>ended</Tag>}
			</div>
			<div className="xw-page">
				<div className="xw-wrap">
					<SetupCases view={view} />
					<SetupVersions view={view} />
					<SetupQuestions rubrics={experiment.rubrics} rubric={props.rubric} />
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

const SIDE_WORDS = { tuning: "worked on", test: "held back" } as const;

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
				<table className="xw-tbl" data-component="SetupCaseTable">
					<thead>
						<tr>
							<th>Case</th>
							<th className="num">Calls</th>
							<th>Set</th>
						</tr>
					</thead>
					<tbody>
						{view.cases.map((each) => (
							<tr className="row" key={each.name}>
								<td>
									<code>{each.name}</code>{" "}
									{disputed.includes(each.name) && (
										<Tag tone="wait" title="it is unclear what is right here">
											disputed
										</Tag>
									)}
								</td>
								<td className="num">{each.calls}</td>
								<td>
									<Tag tone={each.set === "tuning" ? "acc" : "plain"}>
										{SIDE_WORDS[each.set]}
									</Tag>
								</td>
							</tr>
						))}
					</tbody>
				</table>
			)}
		</div>
	);
}

function SetupVersions({ view }: { view: SetupView }) {
	const instance = useExperimentsInstance();
	const now = useSecondTick(
		instance?.versions?.some((each) => each.state === "starting") ?? false,
	);
	const original = view.versions.find((each) => each.original);
	return (
		<div className="xw-step" data-component="SetupVersions">
			<h2>Versions</h2>
			<div className="xw-versions">
				{view.versions.map((version) => (
					<VersionCard
						key={version.name}
						version={version}
						original={original}
						serving={instance?.versions?.find(
							(each) => each.name === version.name,
						)}
						now={now}
					/>
				))}
			</div>
		</div>
	);
}

/** A version card's dot, by its server's state. */
const DOT_CLASS_OF: Record<VersionServingState, string> = {
	ready: "",
	starting: " xo-dot-starting",
	stopped: " xo-dot-off",
	missing: " xo-dot-off",
};

/** The time now, ticking each second while `ticking` (a server starting): its seconds count up. */
function useSecondTick(ticking: boolean): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!ticking) return;
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [ticking]);
	return now;
}

export function VersionCard(props: {
	version: SetupVersion;
	original?: SetupVersion;
	serving?: VersionServing;
	now: number;
}) {
	const { version, serving } = props;
	const state = serving?.state ?? "stopped";
	return (
		<article
			className={`xw-ver${version.original ? "" : " new"}`}
			data-component="VersionCard"
			data-testid={`version-card-${version.name}`}
		>
			<div className="xw-ver-head">
				<b>{version.name}</b>
				<Tag tone={version.original ? "plain" : "acc"} title={version.commit}>
					{/* GP1 GUI-11: a ref that is the commit (short or whole) is said once */}
					{version.commit.startsWith(version.ref)
						? version.commit.slice(0, 7)
						: `${version.ref} · ${version.commit.slice(0, 7)}`}
				</Tag>
				<span className={`st ${state}`}>
					<span className={`xo-dot${DOT_CLASS_OF[state]}`} />
					{servingWordsOf(serving, props.now)}
				</span>
			</div>
			{version.original ? (
				version.reused ? (
					<span
						className="faint xw-small"
						title={`the original's samples are reused until ${version.commit.slice(0, 7)} changes`}
					>
						{version.reused} samples reused
					</span>
				) : null
			) : (
				<>
					{version.why && <p className="why">{version.why}</p>}
					{version.changes.length > 0 && (
						<DiffSummary version={version} original={props.original} />
					)}
				</>
			)}
		</article>
	);
}

/** The questions in force, or as an earlier set had them. */
function SetupQuestions(props: {
	rubrics: ExperimentState["rubrics"];
	rubric?: number;
}) {
	const { rubrics } = props;
	const [numbered, setNumbered] = useState(props.rubric);
	const place = useRef<HTMLDivElement>(null);
	useEffect(() => {
		setNumbered(props.rubric);
		if (props.rubric) place.current?.scrollIntoView({ block: "start" });
	}, [props.rubric]);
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
			<RubricTable criteria={shown.criteria} />
		</div>
	);
}
