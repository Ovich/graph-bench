// The start wizard (node-replay T10, the prototype's `StartWizard`), view-only: the agent sets each step and closes it
// with the person's ok in their words (`gbench experiment --ok '<their words>'`); the page shows where it stands. Steps
// closed can be looked at again; steps the agent has not reached are disabled, the agent's command their hint.
import {
	type ExperimentState,
	type ExperimentsOverview,
	type HeldRubric,
	type TaggedCases,
	type VersionServing,
	type VersionServingState,
	WIZARD_STEPS,
	type WizardStep,
	type WizardVersion,
	type WizardView,
} from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { budgetOf, dollarsOf } from "../lib/amount-words";
import { isNotThere, ReadProblem } from "../lib/read-problem";
import { useReadJson, useRetriedRead } from "../lib/use-read-json";
import { DiffSummary } from "./code-diff";
import { OVERVIEW_PATH } from "./experiment-places";
import { useExperimentsInstance } from "./instance-context";
import { RubricTable } from "./rubric-table";
import { Tag } from "./verdict-parts";
import "./start-wizard.css";

export const wizardPathOf = (n: number) => `/api/experiments/${n}/wizard`;

const STEP_WORDS: Record<WizardStep, string> = {
	cases: "Cases",
	versions: "Versions",
	rubric: "Rubric",
	mandate: "Mandate",
	start: "Start",
};

/** What the agent does at each step, in the person's words: only ever a tooltip, never fixed text (PO, T15); no command. */
export const SET_WORDS: Record<WizardStep, string> = {
	cases: "the agent picks the cases: recorded inputs of one node, by tag",
	versions:
		"the pinned original, and every version there is; more join as they are made",
	rubric:
		"the agent writes the rubric: what good means, criterion by criterion",
	mandate: "the agent asks your budget for the experiment",
	start: "the agent asks your yes to start",
};

export type StepMark = "done" | "current" | "pending";

/** Each step's mark: closed with the person's ok, the open one, or not reached; a started experiment has every step done. */
export function stepMarksOf(
	experiment: Pick<ExperimentState, "steps" | "open">,
): {
	step: WizardStep;
	mark: StepMark;
	words?: string;
	since?: string;
	set: boolean;
}[] {
	return WIZARD_STEPS.map((step) => {
		const held = experiment.steps.find((each) => each.step === step);
		const mark: StepMark = held?.ok
			? "done"
			: experiment.open === step
				? "current"
				: "pending";
		return {
			step,
			mark,
			set: held?.set ?? false,
			...(held?.words ? { words: held.words } : {}),
			...(held?.since ? { since: held.since } : {}),
		};
	});
}

/** The step shown first: the open one, else the last closed. */
export const firstShownOf = (
	experiment: Pick<ExperimentState, "steps" | "open">,
): WizardStep => experiment.open ?? "start";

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

export function StartWizardScreen(props: {
	/** The experiment; absent: the open draft's. */
	experiment?: number;
	/** Opened on its rubric step, at this one of its rubrics. */
	rubric?: number;
	liveSeq: number;
	onLab: (address: string) => void;
}) {
	const overview = useReadJson<ExperimentsOverview>(
		props.experiment === undefined ? OVERVIEW_PATH : undefined,
		props.liveSeq,
	);
	const n =
		props.experiment ??
		(overview && "value" in overview ? overview.value.draft?.n : undefined);
	const { reading, retry } = useRetriedRead<WizardView>(
		n === undefined ? undefined : wizardPathOf(n),
		props.liveSeq,
	);
	if (n === undefined)
		return overview && "value" in overview ? (
			<WizardNote testId="wizard-no-draft">
				<b title="your agent drafts one with its question and cases, then sets each step with your ok">
					No draft open
				</b>
				<span className="faint" data-testid="wizard-next-step">
					Ask your agent to draft an experiment; its steps open here.
				</span>
			</WizardNote>
		) : (
			<WizardNote testId="wizard-loading">Reading the draft…</WizardNote>
		);
	if (!reading)
		return <WizardNote testId="wizard-loading">Reading exp:{n}…</WizardNote>;
	if ("problem" in reading)
		return (
			<ReadProblem
				testId="wizard-problem"
				what={`exp:${n}`}
				problem={reading.problem}
				onRetry={retry}
				{...(isNotThere(reading.problem)
					? {
							next: "There is no such experiment: open one from the experiments overview.",
						}
					: {})}
			/>
		);
	return <StartWizard view={reading.value} rubric={props.rubric} />;
}

function WizardNote(props: { testId: string; children: React.ReactNode }) {
	return (
		<section className="xw" data-component="StartWizard">
			<div className="xw-page">
				<div className="xw-note" data-testid={props.testId}>
					{props.children}
				</div>
			</div>
		</section>
	);
}

export function StartWizard(props: { view: WizardView; rubric?: number }) {
	const { view } = props;
	const { experiment } = view;
	const [shown, setShown] = useState<WizardStep>(
		props.rubric ? "rubric" : firstShownOf(experiment),
	);
	const [numbered, setNumbered] = useState(props.rubric);
	// the agent moved on, or another rubric was asked for: show that step
	const open = experiment.open;
	useEffect(() => {
		setShown(props.rubric ? "rubric" : (open ?? "start"));
		setNumbered(props.rubric);
	}, [open, props.rubric]);
	const marks = stepMarksOf(experiment);
	const { rubrics } = experiment;
	const rubric = rubrics.find(({ n }) => n === numbered) ?? rubrics.at(-1);
	const held = marks.find((each) => each.step === shown);
	const draft = experiment.phase === "draft";
	return (
		<section
			className="xw"
			data-component="StartWizard"
			data-testid="start-wizard"
		>
			<div className="xw-pg-h">
				<b>{draft ? "New experiment" : "Experiment setup"}</b>
				<span className="soft">
					{view.node
						? `${view.node.name} · ${view.node.graph}`
						: "no cases yet"}
				</span>
				<code className="faint">{experiment.address}</code>
				{!draft && <Tag>{experiment.phase}</Tag>}
			</div>
			<div className="xw-page">
				<div className="xw-wrap">
					<p className="xw-q">
						{experiment.question}
						{experiment.why && (
							<span className="faint"> · {experiment.why}</span>
						)}
					</p>
					<ol
						className="xw-stepper"
						data-component="Stepper"
						aria-label="the wizard's steps"
					>
						{marks.map(({ step, mark }, index) => (
							<li key={step}>
								<button
									type="button"
									className={mark}
									aria-current={shown === step ? "step" : undefined}
									disabled={mark === "pending"}
									title={
										mark === "pending"
											? `the agent has not reached this step: ${SET_WORDS[step]}`
											: mark === "current"
												? "the agent is at this step"
												: "closed with the person's ok"
									}
									onClick={() => setShown(step)}
								>
									<span className="n">{mark === "done" ? "✓" : index + 1}</span>
									<span className="label">{STEP_WORDS[step]}</span>
								</button>
							</li>
						))}
					</ol>
					{held && (
						<StepOk
							{...held}
							words={shown === "rubric" && rubric ? rubric.words : held.words}
						/>
					)}
					{shown === "cases" && <CasesStep view={view} />}
					{shown === "versions" && <VersionsStep view={view} />}
					{shown === "rubric" && (
						<RubricStep
							rubrics={rubrics}
							rubric={rubric}
							onRubric={setNumbered}
						/>
					)}
					{shown === "mandate" && <MandateStep view={view} />}
					{shown === "start" && <StartStep view={view} />}
				</div>
			</div>
		</section>
	);
}

/** The person's ok on what the step shown holds, in their words, and what joined after them; or what the step waits for. */
function StepOk(held: ReturnType<typeof stepMarksOf>[number]) {
	const { step, words, since } = held;
	if (held.mark === "done") {
		if (!words && step === "versions" && since) return null;
		const tag = words || step !== "versions" ? "agreed" : "original alone";
		return (
			<p className="xw-ok" data-testid="step-ok">
				<Tag tone={words ? "ok" : "plain"}>{tag}</Tag>
				{words && <q>{words}</q>}
				{since && (
					<span
						className="faint"
						title="joined after these words, which were not said of them"
					>
						· {since} since
					</span>
				)}
			</p>
		);
	}
	return (
		<p
			className="xw-ok faint"
			data-testid="step-waits"
			title={held.set ? "the agent asks for your ok" : SET_WORDS[step]}
		>
			{/* GP1 GUI-11: plain words, never `open · set` */}
			<Tag tone="wait">
				{held.set ? "waiting for your ok" : "the agent is setting it"}
			</Tag>
		</p>
	);
}

/** A `?` that says more on hover and on focus. */
const Hint = (props: { words: string }) => (
	<button
		type="button"
		className="xw-hint"
		title={props.words}
		aria-label={props.words}
	>
		?
	</button>
);

function Figure(props: {
	value: React.ReactNode;
	words: React.ReactNode;
	muted?: boolean;
}) {
	return (
		<div className="xw-figure">
			<b className={props.muted ? "muted" : undefined}>{props.value}</b>
			<span>{props.words}</span>
		</div>
	);
}

/** One set's cases; the threads they come from when fewer, and how many a verdict needs when there are not enough. */
function SetFigure(props: {
	count: number;
	words: string;
	cases: TaggedCases | undefined;
}) {
	const { count, words, cases } = props;
	const isShort = cases !== undefined && cases.threads < cases.needed;
	return (
		<Figure
			value={count}
			muted={count === 0}
			words={
				<>
					{words}
					{cases &&
						cases.threads < count &&
						` · ${cases.threads} ${cases.threads === 1 ? "thread" : "threads"}`}
					{isShort && (
						<span
							className="xw-short"
							title="a verdict counts the threads its cases come from: the turns of one conversation, or cases of one input, count as one"
						>
							{" "}
							· {cases.needed} needed
						</span>
					)}
				</>
			}
		/>
	);
}

function CasesStep(props: { view: WizardView }) {
	const { view } = props;
	const { cases } = view.experiment;
	const tuning = view.cases.filter((each) => each.set === "tuning").length;
	const test = view.cases.length - tuning;
	return (
		<div className="xw-step" data-component="NodeCases">
			<h2>Cases</h2>
			<div className="xw-figures">
				<Figure value={view.cases.length} words="cases" />
				<SetFigure count={tuning} words="tuning set" cases={cases?.tuning} />
				<SetFigure count={test} words="test set" cases={cases?.test} />
				<Figure value={view.recordings} words="recordings" />
			</div>
			{view.node && cases && (
				<p className="faint xw-pick" data-component="CasePick">
					node <code>{view.node.name}</code> · tag{" "}
					<code>{cases.tuning.tag}</code>
					{cases.test && (
						<>
							{" "}
							· test <code>{cases.test.tag}</code>, kept apart
						</>
					)}
				</p>
			)}
			{view.node && (
				<div className="xw-chain" data-component="ReplayChain">
					<span className="faint">replay</span>
					<span className="node start">{view.node.name}</span>
					<Hint words="each sample re-runs the node from the state it received in the recorded run, with the recorded clock and config; --through runs on to a later node" />
				</div>
			)}
			{view.cases.length === 0 ? (
				<p className="faint" data-testid="no-cases" title={SET_WORDS.cases}>
					No cases yet
				</p>
			) : (
				<table className="xw-tbl" data-component="NodeCaseTable">
					<thead>
						<tr>
							<th>Case</th>
							<th>Labels</th>
							<th className="hide-s">Source run</th>
							<th className="num">Calls</th>
							<th>Set</th>
						</tr>
					</thead>
					<tbody>
						{view.cases.map((each) => (
							<tr className="row" key={each.name}>
								<td>
									<code>{each.name}</code>
								</td>
								<td>
									<Tag>{each.node}</Tag>
									{each.namespace && (
										<span className="faint" title={each.namespace}>
											{" "}
											in {each.namespace.split(":")[0]}
										</span>
									)}
								</td>
								<td className="hide-s faint">{each.sourceRun}</td>
								<td className="num">{each.calls}</td>
								<td>
									<Tag tone={each.set === "tuning" ? "acc" : "plain"}>
										{each.set}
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

function VersionsStep(props: { view: WizardView }) {
	const { view } = props;
	const instance = useExperimentsInstance();
	const now = useSecondTick(
		instance?.versions?.some((each) => each.state === "starting") ?? false,
	);
	const original = view.versions.find((each) => each.original);
	return (
		<div className="xw-step" data-component="VersionsStep">
			<h2>Versions</h2>
			{view.versions.length === 0 ? (
				<p
					className="faint"
					data-testid="no-versions"
					title={SET_WORDS.versions}
				>
					No version yet
				</p>
			) : (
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
			)}
			{view.experiment.droppedVersions && (
				<p className="faint" data-testid="dropped-versions">
					left out, dropped before: {view.experiment.droppedVersions.join(", ")}
				</p>
			)}
			{view.estimate && (
				<SpendEstimateFigures
					estimate={view.estimate}
					budget={view.experiment.mandate?.budget}
				/>
			)}
			<VersionSetup setup={view.setup} />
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
	version: WizardVersion;
	original?: WizardVersion;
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
				<>
					<span className="faint mono">
						{serving?.port ? `:${serving.port} · ` : ""}pinned
					</span>
					{version.reused ? (
						<span
							className="faint xw-small"
							title={`the original's samples are reused until ${version.commit.slice(0, 7)} changes`}
						>
							{version.reused} samples reused
						</span>
					) : null}
				</>
			) : (
				<>
					{version.why && <p className="why">{version.why}</p>}
					{version.changes.length > 0 && (
						<DiffSummary version={version} original={props.original} />
					)}
					{serving?.port && <span className="faint mono">:{serving.port}</span>}
				</>
			)}
		</article>
	);
}

export function SpendEstimateFigures(props: {
	estimate: NonNullable<WizardView["estimate"]>;
	budget?: number;
}) {
	const { estimate } = props;
	return (
		<div className="xw-figures" data-component="SpendEstimate">
			<Figure
				value={dollarsOf(estimate.perSample)}
				words={
					<>
						per sample · {Math.round(estimate.calls * 10) / 10}{" "}
						{estimate.calls === 1 ? "call" : "calls"}
						<Hint words="from the recorded calls of each case, summed, priced by today's table" />
					</>
				}
			/>
			<Figure
				value={dollarsOf(estimate.perVersion)}
				words={`a version, at n = ${estimate.n}${props.budget === undefined ? "" : ` · budget ${budgetOf(props.budget)}`}`}
			/>
			{estimate.samples > 0 && (
				<Figure
					value={dollarsOf(estimate.total)}
					words={`${estimate.samples} samples to send now`}
				/>
			)}
		</div>
	);
}

function VersionSetup(props: { setup: WizardView["setup"] }) {
	const { setup } = props;
	return (
		<details className="xw-calls" data-component="VersionSetup">
			<summary>setup · project</summary>
			{"missing" in setup ? (
				<p className="faint">{setup.missing}</p>
			) : (
				<dl className="xw-setup">
					<dt>install</dt>
					<dd>
						{setup.install ? (
							<code>{setup.install}</code>
						) : (
							<span className="faint">none</span>
						)}
					</dd>
					<dt>serve</dt>
					<dd>
						<code>{setup.serve}</code>
					</dd>
					<dt>copy</dt>
					<dd>
						{setup.copy?.length ? (
							setup.copy.map((path) => <code key={path}>{path} </code>)
						) : (
							<span className="faint">nothing</span>
						)}
					</dd>
				</dl>
			)}
		</details>
	);
}

/** One rubric whole, the one in force unless another is asked for: a change leaves the ones before it as they were agreed. */
function RubricStep(props: {
	rubrics: HeldRubric[];
	rubric?: HeldRubric;
	onRubric: (n: number) => void;
}) {
	const { rubric, rubrics } = props;
	return (
		<div className="xw-step" data-component="RubricStep">
			<h2>
				Rubric
				{rubrics.length > 1 &&
					rubrics.map(({ n, at }) => (
						<button
							key={n}
							type="button"
							className="xw-nth"
							aria-pressed={n === rubric?.n}
							title={`${n === rubrics.length ? "in force" : "held"} from ${new Date(at).toLocaleString("sv-SE").slice(0, 16)}`}
							onClick={() => props.onRubric(n)}
						>
							{n}
						</button>
					))}
			</h2>
			{!rubric ? (
				<p className="faint" data-testid="no-rubric" title={SET_WORDS.rubric}>
					No rubric yet
				</p>
			) : (
				<>
					{(rubric.judge || rubric.why) && (
						<p className="faint xw-pick">
							{rubric.judge && (
								<>
									judge brief <code>{rubric.judge.name}</code>
								</>
							)}
							{rubric.judge && rubric.why ? " · " : ""}
							{rubric.why}
						</p>
					)}
					<RubricTable criteria={rubric.criteria} />
				</>
			)}
		</div>
	);
}

function MandateStep(props: { view: WizardView }) {
	const { experiment } = props.view;
	const instance = useExperimentsInstance();
	const spending = instance?.spending;
	return (
		<div className="xw-step" data-component="MandateStep">
			<h2>Mandate</h2>
			<div className="xw-figures">
				<Figure
					value={experiment.mandate ? budgetOf(experiment.mandate.budget) : "—"}
					words="budget, both sides"
					muted={!experiment.mandate}
				/>
				<Figure value={dollarsOf(experiment.spent)} words="spent" />
				<Figure
					value={spending ? dollarsOf(spending.left) : "—"}
					words={
						spending
							? `left of the ${budgetOf(spending.cap.dollars)} cap`
							: "no project cap"
					}
					muted={!spending}
				/>
			</div>
			{experiment.mandate?.why && !experiment.mandate.changed && (
				<p className="soft">{experiment.mandate.why}</p>
			)}
			{props.view.estimate && (
				<SpendEstimateFigures
					estimate={props.view.estimate}
					budget={experiment.mandate?.budget}
				/>
			)}
		</div>
	);
}

/** What starting means, in a line: the cases, the versions, the criteria, the budget (GP1, GUI-11). */
export function startSummaryOf(
	experiment: Pick<
		ExperimentState,
		"cases" | "versions" | "rubric" | "mandate"
	>,
): string {
	const criteria = experiment.rubric?.criteria.length ?? 0;
	return [
		experiment.cases ? `cases ${experiment.cases.tuning.tag}` : undefined,
		experiment.versions?.length
			? `versions ${experiment.versions.map((each) => each.name).join(", ")}`
			: undefined,
		`${criteria} ${criteria === 1 ? "criterion" : "criteria"}`,
		experiment.mandate
			? `budget ${budgetOf(experiment.mandate.budget)}`
			: undefined,
	]
		.filter(Boolean)
		.join(" · ");
}

function StartStep(props: { view: WizardView }) {
	const { experiment } = props.view;
	const started = experiment.phase !== "draft";
	const missing = experiment.steps.filter(
		(each) => each.step !== "start" && !each.ok,
	);
	return (
		<div className="xw-step" data-component="StartStep">
			<h2>Start</h2>
			{started ? (
				<p className="soft" data-testid="started">
					Started
				</p>
			) : missing.length ? (
				<p className="faint">
					Waiting on {missing.map((each) => each.step).join(", ")}.
				</p>
			) : (
				<p className="soft" data-testid="start-summary" title={SET_WORDS.start}>
					{startSummaryOf(experiment)}: waiting for your yes.
				</p>
			)}
		</div>
	);
}
