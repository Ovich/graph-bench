// The mandate (experiments#D2, #D24; v17 `Mandate`): one muted line, good · involve, opening the six fields and the human's agreement.
import type {
	ExperimentDetail,
	HumanWords,
	InvolveMode,
} from "@graph-bench/contracts";
import { useRef, useState } from "react";
import { dollarsOf } from "../lib/amount-words";
import { useDismiss } from "../lib/dismiss";
import { momentWordsOf } from "../lib/local-time";
import { useOpenRubric } from "./comparisons/rubric-line";

/** The path every request's reply text is at. */
const REPLY_TEXT = "response.content[0].text";

const TRIGGERS = {
	keep: "a version is kept",
	"out-of-mandate": "it goes beyond what you agreed",
	"against-good": "a version does worse on what is good",
};
/** When the agent asks the human, as a human says it. */
export function involveSaidOf(involve: InvolveMode): string {
	switch (involve.mode) {
		case "together":
			return "you decide each step with the agent";
		case "at-end":
			return "the agent goes on alone and shows you at the end";
		case "every rounds":
			return `the agent shows you every ${involve.rounds} rounds of sends`;
		case "every dollars":
			return `the agent shows you every $${involve.dollars}`;
		case "on":
			return `the agent asks you before ${involve.triggers
				.map((each) =>
					each.trigger === "budget"
						? `${Math.round(each.share * 100)}% of the budget is spent`
						: TRIGGERS[each.trigger],
				)
				.join(", or ")}`;
	}
}

const agreementOf = (words: HumanWords[]) =>
	words.find((each) => each.on === "agreement");

export function ExperimentMandate(props: { experiment: ExperimentDetail }) {
	const openRubric = useOpenRubric();
	const { mandate, spent, runSpend, agreedAt } = props.experiment;
	const rubric = props.experiment.rubrics.at(-1);
	const unasked = props.experiment.humanWords.filter(
		(words) => words.on === "answer",
	);
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDetailsElement>(null);
	useDismiss(open, root, () => setOpen(false));
	const agreement = agreementOf(props.experiment.humanWords);
	return (
		<details
			className="xh2"
			ref={root}
			open={open}
			onToggle={(event) => setOpen(event.currentTarget.open)}
			data-testid="experiment-mandate"
			data-component="experiment-mandate"
		>
			<summary>
				mandate
				<span className="hd-chev" aria-hidden="true">
					▾
				</span>
			</summary>
			<dl>
				<dt>question</dt>
				<dd>{mandate.question}</dd>
				<dt>good</dt>
				<dd>
					{rubric?.checks?.map((check) => (
						<div key={check.name} data-component="experiment-rubric">
							<b>{check.name}</b> {check.passesWhen}{" "}
							<span className="f">
								·{" "}
								{check.grader === "script" ? "check" : `${check.grader} grader`}
							</span>
						</div>
					)) ?? rubric?.good}
					{rubric?.checks && (
						<button
							type="button"
							className="cp-link"
							onClick={() => {
								setOpen(false);
								openRubric();
							}}
						>
							how it changed, in the list
						</button>
					)}
				</dd>
				<dt>read</dt>
				<dd>
					{mandate.read.map((path) => (
						<div key={path}>
							{path === REPLY_TEXT ? "the sample's text" : <code>{path}</code>}
						</div>
					))}
				</dd>
				<dt>budget</dt>
				<dd>
					{dollarsOf(mandate.budget)} for samples, {dollarsOf(spent)} spent
					{runSpend.runs > 0 && (
						<div className="f">
							graph runs are apart: {dollarsOf(runSpend.spent)} over{" "}
							{runSpend.runs}
							{runSpend.unpriced > 0 && `, ${runSpend.unpriced} with no price`}
						</div>
					)}
				</dd>
				<dt>involve</dt>
				<dd>{involveSaidOf(mandate.involve)}</dd>
				{mandate.peers.length > 0 && (
					<>
						<dt>peers</dt>
						<dd>
							{mandate.peers.map((peer) => (
								<div key={peer.name}>
									{peer.name} <span className="f">· {peer.looksFor}</span>
								</div>
							))}
						</dd>
					</>
				)}
				<dt>agreed</dt>
				<dd data-testid="mandate-agreed">
					{agreement
						? `“${agreement.words}”, your words`
						: agreedAt
							? momentWordsOf(agreedAt)
							: "not yet: proposed, not agreed"}
				</dd>
				{unasked.length > 0 && (
					<>
						<dt>you said</dt>
						<dd>
							{unasked.map((words) => (
								<div key={words.at}>
									“{words.words}”{" "}
									<span className="f">
										{momentWordsOf(words.at)}
										{words.asked && `, asked: ${words.asked}`}
									</span>
								</div>
							))}
						</dd>
					</>
				)}
			</dl>
		</details>
	);
}
