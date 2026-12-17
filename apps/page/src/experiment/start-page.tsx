// Starting an experiment: the stepper the agent drives, then each part as it stands now. Read-only: the agent fills it
// through the CLI, the person answers in the chat.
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

/** The wizard's pages: the five parts the person agrees to, then all of them at once. */
const PAGES = [
	"baseline",
	"cases",
	"rubric",
	"budget",
	"involvement",
	"summary",
] as const;
type Page = (typeof PAGES)[number];

/** The page a server step opens on: involvement rides with budget there, the yes is the summary. */
const pageOf = (step?: SetupStep): Page | undefined =>
	step === "baseline" ||
	step === "cases" ||
	step === "rubric" ||
	step === "budget"
		? step
		: step === "your yes"
			? "summary"
			: undefined;

const isSet = (setup: ExperimentSetup, page: Page): boolean =>
	page === "summary"
		? setup.missing.length === 0
		: page === "involvement"
			? Boolean(setup.involve)
			: Boolean(setup[page]);

function BaselinePart(props: { setup: ExperimentSetup }) {
	const { baseline } = props.setup;
	return baseline ? (
		<>
			<code>{baseline.name}</code>
			<Why why={baseline.why} />
		</>
	) : (
		<Missing />
	);
}

function CasesPart(props: { setup: ExperimentSetup }) {
	const { cases } = props.setup;
	return cases ? (
		<>
			{cases.count}, {cases.held} held out
			{cases.source && ` · ${cases.source}`}
			<Why why={cases.why} />
		</>
	) : (
		<Missing />
	);
}

function BudgetPart(props: { setup: ExperimentSetup }) {
	const { budget } = props.setup;
	return budget ? (
		<>
			{dollarsOf(budget.dollars)}
			{budget.estimate !== undefined && (
				<span className="f"> · baseline ~{dollarsOf(budget.estimate)}</span>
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

function RubricPart(props: { setup: ExperimentSetup; compact?: boolean }) {
	const { rubric } = props.setup;
	if (!rubric) return <Missing />;
	if (props.compact)
		return (
			<>
				{rubric.criteria.length} judged:{" "}
				{rubric.criteria.map((c) => c.name).join(", ")}
				<div className="f">
					{rubric.checks.length} checks:{" "}
					{rubric.checks.map((c) => c.name).join(", ")}
					{rubric.judge && ` · judge ${rubric.judge.name}`}
				</div>
			</>
		);
	return (
		<div data-testid="start-rubric">
			<Why why={rubric.why} />
			<h4>Judged ({rubric.criteria.length} of at most 5)</h4>
			<table className="start-table">
				<tbody>
					{rubric.criteria.map(({ name, asks }) => (
						<tr key={name}>
							<th>{name}</th>
							<td>{asks}</td>
						</tr>
					))}
				</tbody>
			</table>
			<h4>Checks ({rubric.checks.length})</h4>
			<table className="start-table">
				<tbody>
					{rubric.checks.map(({ name, passesWhen }) => (
						<tr key={name}>
							<th>{name}</th>
							<td>{passesWhen}</td>
						</tr>
					))}
				</tbody>
			</table>
			{rubric.judge && <h4>Judge brief, {rubric.judge.name}</h4>}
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
		touched ?? PAGES.find((each) => !isSet(setup, each)) ?? "summary",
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
								{each === "summary" && waits && <Waits />}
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
						{page === "summary"
							? waits
								? "all parts set"
								: `missing: ${setup.missing.join(", ")}`
							: isSet(setup, page)
								? "set"
								: "missing"}
						{page === touched && " · changed last by the agent"}
					</span>
				</h3>
				{page === "baseline" && <BaselinePart setup={setup} />}
				{page === "cases" && <CasesPart setup={setup} />}
				{page === "rubric" && <RubricPart setup={setup} />}
				{page === "budget" && <BudgetPart setup={setup} />}
				{page === "involvement" && <InvolvePart setup={setup} />}
				{page === "summary" && (
					<dl className="start-parts">
						<dt>baseline</dt>
						<dd>
							<BaselinePart setup={setup} />
						</dd>
						<dt>cases</dt>
						<dd>
							<CasesPart setup={setup} />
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
					</dl>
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
