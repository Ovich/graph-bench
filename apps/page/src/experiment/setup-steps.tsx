// An experiment `start --check` drafted or checked, not started (prototype setup-progress): on its line, how many of its four
// steps are done and the next; under the line, once pressed, each step in the CLI's own words and, once checked, the mix of
// cases it chose against the one its balance wants.
import type { BalanceValue, ExperimentSetup } from "@graph-bench/contracts";
import { budgetOf, countOf } from "../lib/amount-words";
import { Progress } from "./progress";
import { lastWordsOf } from "./verdict-figures";
import "./setup-steps.css";

const STEPS = ["drafted", "questions", "checked", "budget"] as const;

const NEXT: Record<ExperimentSetup["done"], string> = {
	1: "next: write its questions",
	2: "next: check it",
	3: "next: the person's yes to a budget",
	4: "ready: next, start it",
};

/** On the experiment's line: `setup 3 of 4`, then what comes next. */
export const SetupProgress = ({ setup }: { setup: ExperimentSetup }) => (
	<span data-component="SetupProgress">
		<Progress doing="setup" done={setup.done} of={STEPS.length} />
		<span className="sp-next">{NEXT[setup.done]}</span>
	</span>
);

/** Its goal once written, else its file and that the goal is not. */
export const SetupGoal = ({ setup }: { setup: ExperimentSetup }) =>
	setup.goal ? (
		<span className="dg-words">{setup.goal}</span>
	) : (
		<span className="dg-words">
			<code>{setup.file}</code>{" "}
			<span className="sp-faint">· goal not written</span>
		</span>
	);

/** A value its balance has fewer of than it wants. */
const isShort = ({ chosen, wanted }: BalanceValue) => chosen < wanted;

const labelOf = (key: string, { value }: BalanceValue) => `${key}:${value}`;

function StepWords(props: {
	step: (typeof STEPS)[number];
	setup: ExperimentSetup;
	now: number;
}) {
	const { setup, now } = props;
	const { done, file, checked, budget, questions } = setup;
	switch (props.step) {
		case "drafted":
			return (
				<>
					<code>{file}</code> by <code>start --check</code>, from{" "}
					{countOf(setup.drafted.kept, "case")} kept of {setup.graph}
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
		case "checked": {
			if (!checked)
				return (
					<>
						<code>gbench start {file} --check</code> once the questions are
						written
					</>
				);
			const short = (checked.balance?.values ?? []).filter(isShort);
			return (
				<>
					{checked.chosen} chosen of {checked.of}
					{short.length > 0 && checked.balance && (
						<span className="sp-short">
							{" "}
							· short:{" "}
							{short
								.map(
									(each) =>
										`${labelOf(checked.balance?.key ?? "", each)} ${each.chosen} of ${each.wanted}`,
								)
								.join(", ")}
						</span>
					)}
					{checked.stale > 0 && <> · {checked.stale} stale, not replayed</>}
					{checked.outside.length > 0 && (
						<>
							{" "}
							· {countOf(checked.outside.length, "read")} outside the seed, in{" "}
							{checked.outside.map((namespace) => (
								<code key={namespace}>{namespace} </code>
							))}
						</>
					)}
				</>
			);
		}
		case "budget":
			return budget.given !== undefined ? (
				<>{budgetOf(budget.given)} for this project</>
			) : (
				<>
					{budget.needed === undefined
						? "once checked, what it costs"
						: `needs about ${budgetOf(budget.needed)}`}
					: the person's yes, then{" "}
					<code>gbench budget &lt;dollars&gt; --ok '&lt;their words&gt;'</code>
				</>
			);
	}
}

/** Per value of the balance key: chosen of those wanted, a bar scaled to the wanted; every short value with its fix. */
function CaseMix(props: {
	graph: string;
	balance: NonNullable<NonNullable<ExperimentSetup["checked"]>["balance"]>;
}) {
	const { key, values } = props.balance;
	const wanted = new Set(values.map((each) => each.wanted));
	const short = values.filter(isShort);
	return (
		<div className="sp-mix" data-component="CaseMix">
			<h4>
				<code>balance: {key}</code>
				{wanted.size === 1 && ` · ${[...wanted][0]} wanted of each value`}
			</h4>
			<div className="sp-mix-grid">
				{values.map((each) => (
					<div key={each.value} className="sp-mix-row">
						<code>{labelOf(key, each)}</code>
						<span
							className="sp-bar"
							title={`${each.chosen} chosen of ${each.wanted} wanted, ${each.kept} kept`}
						>
							<i
								style={{
									width: `${Math.min(100, (100 * each.chosen) / (each.wanted || 1))}%`,
								}}
							/>
						</span>
						<span>
							<span className={isShort(each) ? "sp-short" : undefined}>
								{each.chosen} of {each.wanted}
							</span>{" "}
							<span className="sp-faint">· {each.kept} kept</span>
						</span>
					</div>
				))}
			</div>
			{short.length > 0 && (
				<ul className="sp-fixes">
					<li>
						{short.map((each, at) => (
							<span key={each.value}>
								{at > 0 && " · "}
								<b>{labelOf(key, each)}</b> {each.wanted - each.chosen} more
							</span>
						))}
					</li>
					<li>
						keep using your app with recording on, or seed a state and{" "}
						<code>gbench run {props.graph} --input-file &lt;file&gt;</code>
					</li>
				</ul>
			)}
		</div>
	);
}

/** Under the line once pressed: the four steps, done, next or to do, then the start; beside them the mix once checked. */
export function SetupSteps(props: { setup: ExperimentSetup; now: number }) {
	const { setup } = props;
	const markOf = (at: number) =>
		at < setup.done
			? { kind: "done", mark: "✓", said: "done" }
			: at === setup.done
				? { kind: "now", mark: "●", said: "next" }
				: { kind: "todo", mark: "○", said: "to do" };
	const balance = setup.checked?.balance;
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
						then <code>gbench start {setup.file}</code>
					</span>
				</li>
			</ol>
			{balance ? (
				<CaseMix graph={setup.graph} balance={balance} />
			) : (
				!setup.checked && (
					<div className="sp-faint sp-words">
						The mix of cases shows once it is checked.
					</div>
				)
			)}
		</div>
	);
}
