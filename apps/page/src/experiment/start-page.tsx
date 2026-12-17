// Starting an experiment: four steps the agent sets one at a time (cases, rubric, mandate, start), each shown here and
// closed by the person's ok, given in the chat; the ok on the start is the yes. Read-only, data first: the words a newcomer
// may need sit on the terms themselves, shown on hover, never on the page.
import type {
	CaseRow,
	ExperimentDetail,
	ExperimentSetup,
	SetupStep,
	WizardStep,
} from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { dollarsOf } from "../lib/amount-words";
import { Pulse, Waits } from "../lib/pulse/pulse";
import "./start-page.css";

/** Where the person's word is needed: their yes, or a rubric to revise after a failed self-check. */
const waitsAt = (
	setup: ExperimentSetup,
	step: SetupStep,
	isDraft: boolean,
): boolean =>
	(step === "your yes" && isDraft && setup.missing.length === 0) ||
	(step === "self-check" && setup.selfCheck?.passed === false);

/** The steps, each done, current or missing; the agent's last step rings. */
export function SetupStepper(props: {
	experiment: ExperimentDetail;
	beat: number;
	picked?: SetupStep;
	onPick?: (step: SetupStep) => void;
}) {
	const { setup, state } = props.experiment;
	const isDraft = state === "draft";
	const at =
		setup.touched ?? setup.steps.find((each) => each.state === "current")?.step;
	return (
		<ol
			className="stepper"
			data-testid="setup-stepper"
			data-component="setup-stepper"
		>
			{setup.steps.map(({ step, state: standing }) => (
				<li
					key={step}
					className={`step ${standing}${props.picked === step ? " picked" : ""}`}
					data-step={step}
					data-state={standing}
				>
					<button type="button" onClick={() => props.onPick?.(step)}>
						{step}
						{waitsAt(setup, step, isDraft) && <Waits />}
						{step === at && <Pulse beat={props.beat} />}
					</button>
				</li>
			))}
		</ol>
	);
}

/** The words a newcomer may need, on the term itself: shown on hover, never on the page. */
const HELP = {
	tuning:
		"Cases recorded from the app. Each new version of the prompt answers them and is compared with the current prompt's answers.",
	test: "Never used to tune the prompt. Checked once at the end, to see that the gain holds on cases the agent has not seen.",
	judges:
		"Language models that compare a new version's answers with the current ones, blind, on each question.",
	own: "A judge of its own grades this question alone, each answer on its own.",
	code: "A small script that passes or fails each answer on a fixed rule.",
	agent: "The agent marks each answer pass or fail on this rule.",
	gate: "Must not get worse: a version clearly worse on it is never better, whatever it wins.",
	baseline:
		"The current prompt answers each case 3 times: what every version is compared with.",
	selfCheck:
		"The judges compare the baseline with itself, to check they grade consistently.",
} as const;

const Term = (props: { help: string; children: React.ReactNode }) => (
	<span className="sp-term" title={props.help}>
		{props.children}
	</span>
);

const NotSet = () => <p className="sp-notset">Not set yet.</p>;

/** The agent's reason, in its words, set apart from the data. */
const AgentWhy = (props: { why?: string }) =>
	props.why ? (
		<blockquote className="sp-why" data-component="agent-why">
			<p>{props.why}</p>
			<cite>the agent</cite>
		</blockquote>
	) : null;

/** Technical details, folded: tags, files, folders. */
function Details(props: { rows: [string, React.ReactNode][] }) {
	const rows = props.rows.filter(([, value]) => value);
	if (!rows.length) return null;
	return (
		<details className="sp-details" data-component="step-details">
			<summary>Details</summary>
			<dl>
				{rows.map(([key, value]) => (
					<div key={key}>
						<dt>{key}</dt>
						<dd>{value}</dd>
					</div>
				))}
			</dl>
		</details>
	);
}

const Path = (props: { path: string }) => (
	<code className="sp-path" title={props.path}>
		{props.path}
	</code>
);

const GateChip = () => (
	<span className="sp-gate" title={HELP.gate}>
		<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
			<path
				d="M6 1 10.5 2.8v3c0 2.6-1.9 4.4-4.5 5.2C3.4 10.2 1.5 8.4 1.5 5.8v-3Z"
				fill="currentColor"
			/>
		</svg>
		must not get worse
	</span>
);

const dayOf = (iso: string) =>
	new Date(iso).toLocaleDateString(undefined, {
		day: "numeric",
		month: "short",
	});

/** One list of cases, a flat row each by its lab's identifier; a row opens to what sets it apart and its link. */
function CaseList(props: { title: string; help: string; rows: CaseRow[] }) {
	const [open, setOpen] = useState<string>();
	if (!props.rows.length) return null;
	const days = new Set(props.rows.map((row) => dayOf(row.recorded)));
	return (
		<section className="sp-group" data-component="case-list">
			<h4>
				<Term help={props.help}>{props.title}</Term>{" "}
				<span>{props.rows.length}</span>
				{days.size === 1 && <small>{[...days][0]}</small>}
			</h4>
			<ul className="sp-cases">
				{props.rows.map((row) => {
					const isOpen = open === row.name;
					return (
						<li
							key={row.name}
							className={`sp-case${isOpen ? " open" : ""}`}
							data-component="case-row"
						>
							<button
								type="button"
								aria-expanded={isOpen}
								onClick={() => setOpen(isOpen ? undefined : row.name)}
							>
								<code className="sp-case-name">{row.name}</code>
								<span className="sp-case-hint">
									{row.language && <span>{row.language}</span>}
									<span>~{row.words.toLocaleString()} words</span>
									{days.size > 1 && <span>{dayOf(row.recorded)}</span>}
								</span>
							</button>
							{isOpen && (
								<div className="sp-case-open">
									{row.preview && <p>{row.preview}</p>}
									<a href={`#lab:${row.name}`}>open the case</a>
								</div>
							)}
						</li>
					);
				})}
			</ul>
		</section>
	);
}

function CasesStep(props: { setup: ExperimentSetup }) {
	const { cases, given } = props.setup;
	if (!cases) return <NotSet />;
	const tuning = cases.count - cases.testCount;
	const list = cases.list ?? [];
	return (
		<>
			<h3 className="sp-count" data-component="case-count">
				Cases {cases.count}
				<span>
					· {tuning} tuning · {cases.testCount} test
				</span>
			</h3>
			<div className="sp-split" data-component="case-split">
				<div className="sp-split-bar" aria-hidden="true">
					<span className="tune" style={{ flex: tuning }} />
					{cases.testCount > 0 && (
						<span className="test" style={{ flex: cases.testCount }} />
					)}
				</div>
				<div className="sp-figures">
					<div className="sp-figure">
						<b>{tuning}</b>
						<Term help={HELP.tuning}>tuning cases</Term>
					</div>
					<div className="sp-figure test">
						<b>{cases.testCount}</b>
						<Term help={HELP.test}>test cases</Term>
					</div>
				</div>
			</div>
			{cases.fewer && (
				<p className="sp-caution" role="note" data-component="caution">
					{cases.fewer}
				</p>
			)}
			<AgentWhy why={cases.why} />
			<CaseList
				title="Tuning cases"
				help={HELP.tuning}
				rows={list.filter((row) => !row.isTest)}
			/>
			<CaseList
				title="Test cases"
				help={HELP.test}
				rows={list.filter((row) => row.isTest)}
			/>
			<Details
				rows={[
					["to tune", cases.of && <code>{cases.of}</code>],
					["test", cases.testOf && <code>{cases.testOf}</code>],
					["source", cases.source],
					["answers read by", given?.replies && <code>{given.replies}</code>],
					["sources", given?.sources && <Path path={given.sources} />],
				]}
			/>
		</>
	);
}

type Whole = NonNullable<ExperimentSetup["rubric"]>;

/** A criterion as a card: its name, a gate marked, who grades it; its question; its levels folded; a script's rule. */
function CriterionCard(props: {
	name: string;
	asks: string;
	grader: string;
	graderHelp: string;
	gate?: true;
	script?: string;
	baseline?: Whole["checks"][number]["baseline"];
	dryRun?: Whole["checks"][number]["dryRun"];
	/** Its anchors, grade 1 first. */
	anchors?: string[];
	/** What its own judge is told beside the question. */
	brief?: string;
}) {
	const { baseline, dryRun, anchors, brief } = props;
	return (
		<li
			className={`sp-card${props.gate ? " gated" : ""}`}
			data-component="criterion-card"
		>
			<div className="sp-card-head">
				<b>{props.name}</b>
				{props.gate && <GateChip />}
				<span className="sp-tag" title={props.graderHelp}>
					{props.grader}
				</span>
			</div>
			<p>{props.asks}</p>
			{anchors && (
				<details className="sp-fold">
					<summary>1 to {anchors.length}</summary>
					<ol>
						{anchors.map((line) => (
							<li key={line}>{line}</li>
						))}
					</ol>
				</details>
			)}
			{brief && (
				<details className="sp-fold">
					<summary>its judge is told</summary>
					<p>{brief}</p>
				</details>
			)}
			{(props.script || baseline || dryRun) && (
				<div className="sp-card-foot">
					{props.script && <code>{props.script}</code>}
					{baseline && (
						<span title="Its pass rate on the baseline, as the self-check ran it">
							baseline {baseline.count}/{baseline.of}
						</span>
					)}
					{dryRun && (
						<span title="Its pass rates in the last dry run, on answers the cases already held">
							dry run: {dryRun.a.name} {dryRun.a.count}/{dryRun.a.of} ·{" "}
							{dryRun.b.name} {dryRun.b.count}/{dryRun.b.of}
							{dryRun.gate && (
								<b className={`sp-gate-state ${dryRun.gate.replace(" ", "-")}`}>
									{" "}
									· {dryRun.gate}
								</b>
							)}
						</span>
					)}
				</div>
			)}
		</li>
	);
}

function RubricStep(props: { setup: ExperimentSetup }) {
	const { rubric } = props.setup;
	if (!rubric) return <NotSet />;
	return (
		<div className="sp-rubric" data-testid="start-rubric">
			<AgentWhy why={rubric.why} />
			<h4 className="sp-subhead">
				<Term help={HELP.judges}>Graded by AI judges</Term>{" "}
				<span>{rubric.criteria.length}</span>
			</h4>
			<ul className="sp-cards">
				{rubric.criteria.map(({ name, asks, gate, own, scale, brief }) => (
					<CriterionCard
						key={name}
						name={name}
						asks={asks}
						grader={`${own ? "own AI judge" : "AI judge"} · 1–${scale ? scale.length : 10}`}
						graderHelp={own ? HELP.own : HELP.judges}
						{...(gate ? { gate } : {})}
						{...(scale ? { anchors: scale } : {})}
						{...(brief ? { brief } : {})}
					/>
				))}
			</ul>
			{rubric.checks.length > 0 && (
				<>
					<h4 className="sp-subhead">
						<Term help={HELP.code}>Checked by code</Term>{" "}
						<span>{rubric.checks.length}</span>
					</h4>
					<ul className="sp-cards">
						{rubric.checks.map(
							({ name, passesWhen, gate, script, baseline, dryRun }) => (
								<CriterionCard
									key={name}
									name={name}
									asks={passesWhen}
									grader={`${script ? "code check" : "agent check"} · pass/fail`}
									graderHelp={script ? HELP.code : HELP.agent}
									{...(gate ? { gate } : {})}
									{...(script ? { script } : {})}
									{...(baseline ? { baseline } : {})}
									{...(dryRun ? { dryRun } : {})}
								/>
							),
						)}
					</ul>
				</>
			)}
			{rubric.judge && (
				<details className="sp-brief" data-component="judge-brief">
					<summary>Judge's instructions</summary>
					<pre>{rubric.judge.text}</pre>
				</details>
			)}
			<Details
				rows={[["judge", rubric.judge && <code>{rubric.judge.name}</code>]]}
			/>
		</div>
	);
}

const NotYet = () => <span className="sp-notset">not set yet</span>;

function MandateStep(props: { setup: ExperimentSetup }) {
	const { budget, involve } = props.setup;
	if (!budget && !involve) return <NotSet />;
	return (
		<>
			<div className="sp-figures">
				<div className="sp-figure">
					<b>{budget ? dollarsOf(budget.dollars) : "–"}</b>
					<span>budget</span>
				</div>
				{budget?.estimate !== undefined && (
					<div className="sp-figure test">
						<b>~{dollarsOf(budget.estimate)}</b>
						<Term help={HELP.baseline}>baseline</Term>
					</div>
				)}
			</div>
			<dl className="sp-summary">
				<dt>Asks you</dt>
				<dd>{involve ? involve.words : <NotYet />}</dd>
			</dl>
			<AgentWhy why={budget?.why ?? involve?.why} />
		</>
	);
}

const named = (items: { name: string }[]) =>
	items.map((each) => each.name).join(", ");

function StartStep(props: { experiment: ExperimentDetail; isOpen: boolean }) {
	const { setup, question } = props.experiment;
	const { cases, rubric, budget, involve } = setup;
	const gates = rubric
		? [...rubric.criteria, ...rubric.checks].filter((each) => each.gate)
		: [];
	return (
		<>
			<dl className="sp-summary" data-component="start-summary">
				<dt>Question</dt>
				<dd>{question}</dd>
				<dt>Cases</dt>
				<dd>
					{cases ? (
						`${cases.count - cases.testCount} tuning, ${cases.testCount} test`
					) : (
						<NotYet />
					)}
				</dd>
				<dt>Graded by AI judges</dt>
				<dd>{rubric ? named(rubric.criteria) : <NotYet />}</dd>
				{rubric && rubric.checks.length > 0 && (
					<>
						<dt>Checked by code</dt>
						<dd>{named(rubric.checks)}</dd>
					</>
				)}
				{gates.length > 0 && (
					<>
						<dt>
							<Term help={HELP.gate}>Must not get worse</Term>
						</dt>
						<dd>{named(gates)}</dd>
					</>
				)}
				<dt>Budget</dt>
				<dd>{budget ? dollarsOf(budget.dollars) : <NotYet />}</dd>
				<dt>Asks you</dt>
				<dd>{involve ? involve.words : <NotYet />}</dd>
				<dt>After your yes</dt>
				<dd>
					<Term help={HELP.baseline}>baseline</Term>
					{budget?.estimate !== undefined &&
						` (~${dollarsOf(budget.estimate)})`}
					, <Term help={HELP.selfCheck}>self-check</Term>, then new versions
				</dd>
			</dl>
			{props.isOpen && setup.missing.length === 0 && (
				<div className="sp-yes" data-component="yes-prompt">
					<b>Say yes to the agent in the chat.</b>
				</div>
			)}
		</>
	);
}

const PAGES: readonly WizardStep[] = ["cases", "rubric", "mandate", "start"];
const TITLES: Record<WizardStep, string> = {
	cases: "Cases",
	rubric: "Rubric",
	mandate: "Mandate",
	start: "Start",
};

/** The page of the part the agent set last: budget and involvement are the mandate. */
const pageOf = (step?: SetupStep): WizardStep | undefined =>
	step === "cases" || step === "rubric"
		? step
		: step === "budget"
			? "mandate"
			: undefined;

/** A draft experiment: its own page, one step at a time, the open one first. */
export function StartPage(props: {
	experiment: ExperimentDetail;
	beat: number;
}) {
	const { experiment } = props;
	const { setup } = experiment;
	const wizard =
		setup.wizard ??
		PAGES.map((step) => ({ step, state: "later" as const, set: false }));
	const open = wizard.find((each) => each.state === "current")?.step ?? "start";
	const touched = pageOf(setup.touched);
	const [page, setPage] = useState<WizardStep>(open);
	// a step closes, or the agent sets one: its page comes up; a reload reads the same page and stays
	const seen = useRef({ touched: setup.touched, open });
	useEffect(() => {
		const was = seen.current;
		if (was.touched === setup.touched && was.open === open) return;
		seen.current = { touched: setup.touched, open };
		if (was.open !== open) setPage(open);
		else if (touched) setPage(touched);
	}, [setup.touched, open, touched]);
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (
				event.target instanceof HTMLElement &&
				event.target.closest("input,textarea,select")
			)
				return;
			const at = PAGES.indexOf(page);
			if (event.key === "ArrowRight" && at < PAGES.length - 1)
				setPage(PAGES[at + 1] ?? page);
			else if (event.key === "ArrowLeft" && at > 0)
				setPage(PAGES[at - 1] ?? page);
			else return;
			event.preventDefault();
		};
		addEventListener("keydown", onKey);
		return () => removeEventListener("keydown", onKey);
	}, [page]);
	const at = PAGES.indexOf(page);
	const shown = wizard[at];
	const before = PAGES[at - 1];
	const after = PAGES[at + 1];
	return (
		<div
			className="start-page"
			data-testid="start-page"
			data-component="start-page"
		>
			<header className="sp-head">
				<b>{experiment.id}</b> <span>draft</span>
			</header>
			<ol
				className="sp-stepper"
				data-testid="setup-stepper"
				data-component="setup-stepper"
			>
				{wizard.map(({ step, state, set }, n) => (
					<li
						key={step}
						className={`${state}${set ? " set" : ""}`}
						data-step={step}
						data-state={state}
					>
						<button
							type="button"
							onClick={() => setPage(step)}
							aria-current={page === step ? "step" : undefined}
						>
							<span className="n">{state === "closed" ? "✓" : n + 1}</span>
							<span className="label">{TITLES[step]}</span>
							{state === "current" && set && <Waits />}
							{state === "current" && step === touched && (
								<Pulse beat={props.beat} />
							)}
						</button>
					</li>
				))}
			</ol>
			<section
				className={`sp-step${shown?.state === "later" ? " later" : ""}`}
				data-testid="start-step"
				data-page={page}
			>
				{shown?.state === "closed" && shown.ok !== undefined && (
					<p className="sp-okline" data-component="step-ok">
						✓ <span>your ok:</span> “{shown.ok}”
					</p>
				)}
				{shown?.state === "current" && page !== "start" && (
					<p className="sp-okline current" data-component="step-ok">
						<span>
							{shown.set ? "waiting for your ok" : "being set by the agent"}
						</span>
					</p>
				)}
				{page === "cases" && <CasesStep setup={setup} />}
				{page === "rubric" && <RubricStep setup={setup} />}
				{page === "mandate" && <MandateStep setup={setup} />}
				{page === "start" && (
					<StartStep experiment={experiment} isOpen={open === "start"} />
				)}
			</section>
			<nav className="sp-nav">
				{before ? (
					<button type="button" onClick={() => setPage(before)}>
						← {TITLES[before]}
					</button>
				) : (
					<span />
				)}
				{after && (
					<button type="button" onClick={() => setPage(after)}>
						{TITLES[after]} →
					</button>
				)}
			</nav>
		</div>
	);
}
