// What a pair answers: the last words and the turn before them, read at once; what came earlier is the case's facts.
import type { CaseFacts } from "@graph-bench/contracts";

export function CaseAsked(props: {
	facts: CaseFacts | undefined;
	/** Its facts shown, not folded: beside the answers, to check them against. */
	open?: boolean;
}) {
	const { messages = [], source } = props.facts ?? {};
	const earlier = messages.slice(0, -2);
	return (
		<div className="cp-asked">
			{messages.length > 1 && <p className="before">{messages.at(-2)?.text}</p>}
			<p>{messages.at(-1)?.text}</p>
			{(earlier.length > 0 || source) && (
				<details open={props.open}>
					<summary>the facts of this case</summary>
					{source && <pre>{source}</pre>}
					{earlier.map((message, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: messages keep their order.
						<p key={index}>
							<b>{message.role}</b> {message.text}
						</p>
					))}
				</details>
			)}
		</div>
	);
}
