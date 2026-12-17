// Starting an experiment: the stepper the agent drives, then each part as it stands now. Read-only: the agent fills it
// through the CLI, the person answers in the chat. The cases are information; the rubric and the mandate wait for the
// person's one yes; the baseline (the cases' current requests) and the self-check come after it, as results.
import type {
	ExperimentDetail,
	ExperimentSetup,
	SetupStep,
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

const Missing = () => <span className="missing">missing</span>;

const Why = (props: { why?: string }) =>
	props.why ? <div className="f">{props.why}</div> : null;

/** The wizard's pages: the cases (information), the rubric and the mandate (the person's yes covers both), the start. */
const PAGES = ["cases", "rubric", "mandate", "start"] as const;
type Page = (typeof PAGES)[number];

/** The page a server step opens on: budget and involvement are the mandate, the yes is the start. */
const pageOf = (step?: SetupStep): Page | undefined =>
	step === "cases" || step === "rubric"
		? step
		: step === "budget"
			? "mandate"
			: step === "your yes"
				? "start"
				: undefined;

const isSet = (setup: ExperimentSetup, page: Page): boolean =>
	page === "start"
		? setup.missing.length === 0
		: page === "mandate"
			? Boolean(setup.budget && setup.involve)
			: Boolean(setup[page]);

function CasesPart(props: { setup: ExperimentSetup; compact?: boolean }) {
	const { cases } = props.setup;
	if (!cases) return <Missing />;
	return (
		<>
			{/* one line: the step lays its children out a row each */}
			<div>
				{cases.of ? (
					<>
						{cases.count - cases.held} to tune on <code>{cases.of}</code>,{" "}
						{cases.held} held out
						{cases.heldOf && <code> {cases.heldOf}</code>}
					</>
				) : (
					<>
						{cases.count}, {cases.held} held out
					</>
				)}
				{cases.source &&
					cases.source !==
						`${cases.of}${cases.heldOf ? `, held out ${cases.heldOf}` : ""}` &&
					` · ${cases.source}`}
			</div>
			<Why why={cases.why} />
			<GivenLine given={props.setup.given} />
			{cases.fewer && <div className="sp-fewer">{cases.fewer}</div>}
			{!props.compact && (
				<div className="f">
					the baseline is these cases' current requests, drawn after the yes
				</div>
			)}
		</>
	);
}

/** What every compare reads, given once: the reader by name, the sources folder, its path cut short with the whole on hover. */
function GivenLine(props: { given: ExperimentSetup["given"] }) {
	const { replies, sources } = props.given ?? {};
	if (!replies && !sources) return null;
	return (
		<div className="sp-given">
			{replies && (
				<>
					replies read by <code>{replies}</code>
				</>
			)}
			{replies && sources && " · "}
			{sources && (
				<>
					sources{" "}
					<code className="sp-path" title={sources}>
						{sources}
					</code>
				</>
			)}
		</div>
	);
}

function MandatePart(props: { setup: ExperimentSetup }) {
	return (
		<dl className="start-parts">
			<dt>budget</dt>
			<dd>
				<BudgetPart setup={props.setup} />
			</dd>
			<dt>involvement</dt>
			<dd>
				<InvolvePart setup={props.setup} />
			</dd>
		</dl>
	);
}

function BudgetPart(props: { setup: ExperimentSetup }) {
	const { budget } = props.setup;
	return budget ? (
		<>
			{dollarsOf(budget.dollars)}
			{budget.estimate !== undefined && (
				<span className="f">
					{" "}
					· baseline ~{dollarsOf(budget.estimate)} to draw
				</span>
			)}
			<Why why={budget.why} />
		</>
	) : (
		<Missing />
	);
}

function InvolvePart(props: { setup: ExperimentSetup }) {
	const { involve } = props.setup;
	return involve ? (
		<>
			{involve.words}
			<Why why={involve.why} />
		</>
	) : (
		<Missing />
	);
}

type Whole = NonNullable<ExperimentSetup["rubric"]>;

/** A criterion as a card: its name and who grades it, a gate marked, then its question; a script's rule beneath. */
function CriterionCard(props: {
	name: string;
	asks: string;
	grader: string;
	scale: string;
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
		<li className={`rubric-card${props.gate ? " gated" : ""}`}>
			<div className="rubric-card-head">
				<span className="rubric-card-name">{props.name}</span>
				{props.gate && (
					<span
						className="rubric-tag gate"
						title="A gate: the winner must not be clearly worse on it"
					>
						gate
					</span>
				)}
				<span className="rubric-tag" title={`Graded by ${props.grader}`}>
					{props.grader} · {props.scale}
				</span>
			</div>
			<p className="rubric-card-asks">{props.asks}</p>
			{(anchors || brief) && (
				<details className="rubric-anchors">
					<summary>
						{[anchors && `${anchors.length} anchors`, brief && "brief"]
							.filter(Boolean)
							.join(" · ")}
					</summary>
					{brief && <p className="rubric-brief">{brief}</p>}
					{anchors && (
						<ol>
							{anchors.map((line) => (
								<li key={line}>{line}</li>
							))}
						</ol>
					)}
				</details>
			)}
			{(props.script || baseline || dryRun) && (
				<div className="rubric-card-foot">
					{props.script && <code>{props.script}</code>}
					{baseline && (
						<span
							className="rubric-baseline"
							title="Its pass rate on the baseline, as the self-check ran it"
						>
							baseline {baseline.count}/{baseline.of}
						</span>
					)}
					{dryRun && (
						<span
							className="rubric-baseline"
							title="Its pass rates in the last dry run (--checks-only), on samples the cases already held"
						>
							dry run: {dryRun.a.name} {dryRun.a.count}/{dryRun.a.of} ·{" "}
							{dryRun.b.name} {dryRun.b.count}/{dryRun.b.of}
							{dryRun.gate && (
								<b
									className={`rubric-gate-state ${dryRun.gate.replace(" ", "-")}`}
								>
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

const gated = (name: string, gate?: true) => (gate ? `${name} (gate)` : name);

function RubricPart(props: { setup: ExperimentSetup; compact?: boolean }) {
	const { rubric } = props.setup;
	if (!rubric) return <Missing />;
	if (props.compact)
		return (
			<>
				{rubric.criteria.length} judged:{" "}
				{rubric.criteria.map((c) => gated(c.name, c.gate)).join(", ")}
				<div className="f">
					{rubric.checks.length} checks:{" "}
					{rubric.checks.map((c) => gated(c.name, c.gate)).join(", ")}
					{rubric.judge && ` · judge ${rubric.judge.name}`}
				</div>
			</>
		);
	return (
		<div data-testid="start-rubric">
			<Why why={rubric.why} />
			{[...rubric.criteria, ...rubric.checks].some((each) => each.gate) && (
				<p className="rubric-legend">
					<span className="rubric-tag gate">gate</span> the winner must not be
					clearly worse on it, case by case: better in the picks but worse on a
					gate is no verdict
				</p>
			)}
			<h4>Judged · {rubric.criteria.length} of at most 5</h4>
			<ul className="rubric-cards">
				{rubric.criteria.map(({ name, asks, gate, own, scale, brief }) => (
					<CriterionCard
						key={name}
						name={name}
						asks={asks}
						grader={own ? "own judge" : "judge"}
						scale={scale ? `1–${scale.length}` : "1–10"}
						{...(gate ? { gate } : {})}
						{...(scale ? { anchors: scale } : {})}
						{...(brief ? { brief } : {})}
					/>
				))}
			</ul>
			{rubric.checks.length > 0 && (
				<>
					<h4>Checks · {rubric.checks.length}</h4>
					<ul className="rubric-cards">
						{rubric.checks.map(
							({ name, passesWhen, gate, script, baseline, dryRun }) => (
								<CriterionCard
									key={name}
									name={name}
									asks={passesWhen}
									grader={script ? "script" : "agent"}
									scale="pass/fail"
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
			{rubric.judge && <h4>Judge brief · {rubric.judge.name}</h4>}
			{rubric.judge && (
				<pre className="start-brief" title={rubric.judge.name}>
					{rubric.judge.text}
				</pre>
			)}
		</div>
	);
}

/** A draft experiment: its own page, one part at a time, the agent's last part first. */
export function StartPage(props: {
	experiment: ExperimentDetail;
	beat: number;
}) {
	const { experiment } = props;
	const { setup } = experiment;
	const touched = pageOf(setup.touched);
	const [page, setPage] = useState<Page>(
		touched ?? PAGES.find((each) => !isSet(setup, each)) ?? "start",
	);
	// the agent acts: its part comes up; a reload reads the same part and stays
	const seen = useRef(setup.touched);
	useEffect(() => {
		if (setup.touched !== seen.current) {
			seen.current = setup.touched;
			if (touched) setPage(touched);
		}
	}, [setup.touched, touched]);
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (
				event.target instanceof HTMLElement &&
				event.target.closest("input,textarea,select")
			)
				return;
			const at = PAGES.indexOf(page);
			const step = (by: number) => setPage(PAGES[at + by] ?? page);
			if (event.key === "ArrowRight" && at < PAGES.length - 1) step(1);
			else if (event.key === "ArrowLeft" && at > 0) step(-1);
			else return;
			event.preventDefault();
		};
		addEventListener("keydown", onKey);
		return () => removeEventListener("keydown", onKey);
	}, [page]);
	const waits = experiment.state === "draft" && setup.missing.length === 0;
	const at = PAGES.indexOf(page);
	return (
		<div
			className="start-page"
			data-testid="start-page"
			data-component="start-page"
		>
			<header className="start-head">
				<b>{experiment.id}</b> draft
			</header>
			<ol
				className="stepper wizard"
				data-testid="setup-stepper"
				data-component="setup-stepper"
			>
				{PAGES.map((each, n) => {
					const standing = isSet(setup, each) ? "done" : "missing";
					return (
						<li
							key={each}
							className={`step ${standing}${page === each ? " picked current" : ""}`}
							data-step={each}
							data-state={standing}
						>
							<button
								type="button"
								onClick={() => setPage(each)}
								aria-current={page === each ? "step" : undefined}
							>
								<small>{n + 1}</small>
								{each}
								{each === "start" && waits && <Waits />}
								{each === touched && <Pulse beat={props.beat} />}
							</button>
						</li>
					);
				})}
			</ol>
			<section className="start-step" data-testid="start-step" data-page={page}>
				<h3>
					{page}
					<span className="f">
						{" "}
						·{" "}
						{page === "start"
							? waits
								? "all parts set: the person's yes covers rubric and mandate"
								: `missing: ${setup.missing.join(", ")}`
							: page === "cases"
								? "information"
								: isSet(setup, page)
									? "set"
									: "missing"}
						{page === touched && " · changed last by the agent"}
					</span>
				</h3>
				{page === "cases" && <CasesPart setup={setup} />}
				{page === "rubric" && <RubricPart setup={setup} />}
				{page === "mandate" && <MandatePart setup={setup} />}
				{page === "start" && (
					<dl className="start-parts">
						<dt>cases</dt>
						<dd>
							<CasesPart setup={setup} compact />
						</dd>
						<dt>rubric</dt>
						<dd>
							<RubricPart setup={setup} compact />
						</dd>
						<dt>budget</dt>
						<dd>
							<BudgetPart setup={setup} />
						</dd>
						<dt>involvement</dt>
						<dd>
							<InvolvePart setup={setup} />
						</dd>
						<dt>after the yes</dt>
						<dd>
							the baseline drawn
							{setup.baseline && <code> {setup.baseline.name}</code>}, then the
							self-check
						</dd>
					</dl>
				)}
				{page === "start" && (
					<p className="f sp-yes">
						your yes goes to the agent in chat; it records it
					</p>
				)}
			</section>
			<nav className="start-nav">
				<button
					type="button"
					disabled={at === 0}
					onClick={() => setPage(PAGES[at - 1] ?? page)}
				>
					← {PAGES[at - 1] ?? ""}
				</button>
				<button
					type="button"
					disabled={at === PAGES.length - 1}
					onClick={() => setPage(PAGES[at + 1] ?? page)}
				>
					{PAGES[at + 1] ?? ""} →
				</button>
			</nav>
		</div>
	);
}
