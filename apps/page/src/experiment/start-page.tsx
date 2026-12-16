// Starting an experiment: the stepper the agent drives, then each part as it stands now. Read-only: the agent fills it
// through the CLI, the person answers in the chat.
import type {
	ExperimentDetail,
	ExperimentSetup,
	SetupStep,
} from "@graph-bench/contracts";
import { useState } from "react";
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

/** A draft experiment: its own page, apart from the running one's screen. */
export function StartPage(props: {
	experiment: ExperimentDetail;
	beat: number;
}) {
	const { experiment } = props;
	const { setup } = experiment;
	const [picked, setPicked] = useState<SetupStep>();
	const part = (step: SetupStep) =>
		picked === step ? "start-part picked" : "start-part";
	const rubric = setup.rubric;
	return (
		<div
			className="start-page"
			data-testid="start-page"
			data-component="start-page"
		>
			<header className="start-head">
				<b>{experiment.id}</b> draft · {experiment.question}
			</header>
			<SetupStepper
				experiment={experiment}
				beat={props.beat}
				picked={picked}
				onPick={setPicked}
			/>
			<dl className="start-parts">
				<dt className={part("baseline")}>baseline</dt>
				<dd className={part("baseline")}>
					{setup.baseline ? (
						<>
							<code>{setup.baseline.name}</code>
							<Why why={setup.baseline.why} />
						</>
					) : (
						<Missing />
					)}
				</dd>
				<dt className={part("cases")}>cases</dt>
				<dd className={part("cases")}>
					{setup.cases ? (
						<>
							{setup.cases.count}, {setup.cases.held} held out
							{setup.cases.source && ` · ${setup.cases.source}`}
							<Why why={setup.cases.why} />
						</>
					) : (
						<Missing />
					)}
				</dd>
				<dt className={part("rubric")}>rubric</dt>
				<dd className={part("rubric")} data-testid="start-rubric">
					{rubric ? (
						<>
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
							{rubric.judge && <h4>judge brief, {rubric.judge.name}</h4>}
							{rubric.judge && (
								<pre className="start-brief" title={rubric.judge.name}>
									{rubric.judge.text}
								</pre>
							)}
						</>
					) : (
						<Missing />
					)}
				</dd>
				<dt className={part("budget")}>budget</dt>
				<dd className={part("budget")}>
					{setup.budget ? (
						<>
							{dollarsOf(setup.budget.dollars)}
							{setup.budget.estimate !== undefined && (
								<span className="f">
									{" "}
									· baseline ~{dollarsOf(setup.budget.estimate)}
								</span>
							)}
							<Why why={setup.budget.why} />
						</>
					) : (
						<Missing />
					)}
				</dd>
				<dt className={part("budget")}>involvement</dt>
				<dd className={part("budget")}>
					{setup.involve ? (
						<>
							{setup.involve.words}
							<Why why={setup.involve.why} />
						</>
					) : (
						<Missing />
					)}
				</dd>
			</dl>
		</div>
	);
}
