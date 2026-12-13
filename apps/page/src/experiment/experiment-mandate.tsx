// The mandate (experiments#D2, #D24; v17 `Mandate`): one muted line, good · involve, opening the six fields and the person's agreement.
import {
	type ExperimentDetail,
	involveWordsOf,
	type PersonWords,
} from "@graph-bench/contracts";
import { useRef, useState } from "react";
import { dollarsOf } from "../lib/amount-words";
import { useDismiss } from "../lib/dismiss";
import { localTimeOf } from "../lib/local-time";

const agreementOf = (words: PersonWords[]) =>
	words.find((each) => each.on === "agreement");

export function ExperimentMandate(props: { experiment: ExperimentDetail }) {
	const { mandate, spent, runSpend } = props.experiment;
	const unasked = props.experiment.personWords.filter(
		(words) => words.on === "answer",
	);
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDetailsElement>(null);
	useDismiss(open, root, () => setOpen(false));
	const agreement = agreementOf(props.experiment.personWords);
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
					{mandate.checks?.map((check) => (
						<div key={check.name} data-component="experiment-rubric">
							<b>{check.name}</b> {check.passesWhen}{" "}
							<span className="f">
								· {check.by === "script" ? "a script" : "the judge"}
							</span>
						</div>
					)) ?? mandate.good}
				</dd>
				<dt>read</dt>
				<dd>
					<code>{mandate.read.join(", ")}</code>
				</dd>
				<dt>budget</dt>
				<dd>
					{dollarsOf(mandate.budget)} for lab tries, {dollarsOf(spent)} spent
					{runSpend.runs > 0 && (
						<div className="f">
							graph runs are apart: {dollarsOf(runSpend.spent)} over{" "}
							{runSpend.runs}
							{runSpend.unpriced > 0 && `, ${runSpend.unpriced} with no price`}
						</div>
					)}
				</dd>
				<dt>involve</dt>
				<dd>{involveWordsOf(mandate.involve)}</dd>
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
										{localTimeOf(words.at, "minutes")}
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
