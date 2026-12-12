// The mandate (experiments#D2, #D24; v17 `Mandate`): one muted line, good · involve, opening the six fields and the person's agreement.
import {
	type ExperimentDetail,
	involveWordsOf,
	type PersonWords,
} from "@graph-bench/contracts";
import { dollarsOf } from "../lib/amount-words";

const agreementOf = (words: PersonWords[]) =>
	words.find((each) => each.on === "agreement");

export function ExperimentMandate(props: { experiment: ExperimentDetail }) {
	const { mandate, spent } = props.experiment;
	const agreement = agreementOf(props.experiment.personWords);
	return (
		<details
			className="xh2"
			data-testid="experiment-mandate"
			data-component="experiment-mandate"
		>
			<summary>
				<span className="xg1">
					good:{" "}
					{mandate.checks?.map((check) => check.name).join(" · ") ??
						mandate.good}
				</span>
				<span className="xsep">·</span>
				<span>involve: {involveWordsOf(mandate.involve)}</span>
				<span className="xchev">▸</span>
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
					{dollarsOf(mandate.budget)} · labs {dollarsOf(spent)} spent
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
			</dl>
		</details>
	);
}
