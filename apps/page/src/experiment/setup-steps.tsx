// An experiment drafted, not started (prototype setup-progress): on its line in the list, the next of its three steps; on
// its own page, each step in the CLI's own words.
import type { ExperimentSetup } from "@graph-bench/contracts";
import { budgetOf, countOf } from "../lib/amount-words";
import { lastWordsOf } from "./verdict-figures";
import "./setup-steps.css";

const STEPS = ["drafted", "questions", "budget"] as const;

const NEXT: Record<ExperimentSetup["done"], string> = {
	1: "next: write its questions",
	2: "next: the person's yes to a budget",
	3: "ready",
};

/** On its line in the list: what comes next; ready, that word alone (T123 V2-21: results, not sentences). */
export const SetupNext = ({ setup }: { setup: ExperimentSetup }) => (
	<span data-component="SetupNext">{NEXT[setup.done]}</span>
);

/** V5-m4: a setup of an ended experiment's file is a new experiment from it: never read as that one. */
export const AfterEnded = ({ setup }: { setup: ExperimentSetup }) =>
	setup.after === undefined ? null : (
		<span className="sp-faint">
			a new experiment from <code>{setup.file}</code> (exp:{setup.after} ended)
		</span>
	);

/** Its goal once written, else its file and that the goal is not. */
export const SetupGoal = ({ setup }: { setup: ExperimentSetup }) =>
	setup.goal ?? (
		<>
			<code>{setup.file}</code>{" "}
			<span className="sp-faint">· goal not written</span>
		</>
	);

function StepWords(props: {
	step: (typeof STEPS)[number];
	setup: ExperimentSetup;
	now: number;
}) {
	const { setup, now } = props;
	const { done, file, budget, questions } = setup;
	switch (props.step) {
		case "drafted":
			return (
				<>
					<code>{file}</code>, drafted from{" "}
					{countOf(setup.drafted.kept, "recorded case")} of {setup.graph}
					{setup.drafted.models.length > 0 && (
						<>
							{" "}
							· may pay for <code>{setup.drafted.models.join(", ")}</code>
						</>
					)}{" "}
					<span className="sp-faint">
						· {lastWordsOf(setup.drafted.at, now)}
					</span>
				</>
			);
		case "questions":
			return done < 2 ? (
				<>
					{questions.written} of {questions.of} written: <code>better</code> and{" "}
					<code>must not worsen</code> still hold their placeholders
				</>
			) : (
				<>
					{questions.of} of {questions.of} written · {questions.better} better,{" "}
					{questions.mustNotWorsen} must not worsen
				</>
			);
		case "budget":
			return budget.given !== undefined ? (
				<>{budgetOf(budget.given)} for this project</>
			) : (
				"your yes to a budget, given through your agent"
			);
	}
}

/** On the draft's page: the three steps, done, next or to do, then the start. */
export function SetupSteps(props: { setup: ExperimentSetup; now: number }) {
	const { setup } = props;
	const markOf = (at: number) =>
		at < setup.done
			? { kind: "done", mark: "✓", said: "done" }
			: at === setup.done
				? { kind: "now", mark: "●", said: "next" }
				: { kind: "todo", mark: "○", said: "to do" };
	return (
		<div className="sp-steps" data-component="SetupSteps">
			<ol>
				{STEPS.map((step, at) => {
					const { kind, mark, said } = markOf(at);
					return (
						<li key={step}>
							<span className={`sp-mark ${kind}`} role="img" aria-label={said}>
								{mark}
							</span>
							<span className={`sp-name ${kind}`}>{step}</span>
							<span className="sp-words">
								<StepWords step={step} setup={setup} now={props.now} />
							</span>
						</li>
					);
				})}
				<li>
					<span />
					<span className="sp-then">
						then your agent starts it
						{setup.done === STEPS.length && (
							<>
								: <code>gbench start {setup.file}</code>
							</>
						)}
					</span>
				</li>
			</ol>
		</div>
	);
}
