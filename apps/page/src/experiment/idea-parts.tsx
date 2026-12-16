// What the lists and the panes of an experiment draw alike: a moment, when a row was last sent, a version's name.
import type { ExperimentIdea } from "@graph-bench/contracts";
import { momentOf, momentWordsOf, wholeMomentOf } from "../lib/local-time";

/** A moment beside what happened then, the whole date in its title. */
export const Moment = (props: { at: string; what: string }) => (
	<time
		className="moment"
		dateTime={props.at}
		title={`${props.what} ${wholeMomentOf(props.at)}`}
	>
		{momentWordsOf(props.at)}
	</time>
);

const SENDING = "sending…";
/** What a list says of when a row was sent. */
export interface LastSent {
	/** When its newest round started. */
	at: string;
	rounds: { sending?: number }[];
}
const isSending = (row: LastSent) => row.rounds.some((round) => round.sending);

/**
 * When a row's newest round started, the time the order goes by; while a try of it is being sent, that.
 */
export function SentAt(props: LastSent & { timeOnly?: boolean }) {
	const { day, time } = momentOf(props.at);
	const sending = isSending(props);
	return (
		<time
			className="r sent"
			dateTime={props.at}
			title={`last sent ${wholeMomentOf(props.at)}`}
			data-testid="sent-at"
		>
			{sending ? (
				SENDING
			) : (
				<>
					{day && !props.timeOnly && <span>{day} </span>}
					<span>{time}</span>
				</>
			)}
		</time>
	);
}

/** What that takes for these rows, in characters: never less than the word, or the columns would step aside at each send. */
export const sentCharsOf = (rows: LastSent[]): number =>
	Math.max(
		SENDING.length,
		...rows.map((row) => {
			const { day, time } = momentOf(row.at);
			return isSending(row) ? 0 : (day ? `${day} ${time}` : time).length;
		}),
	);

/** The idea in the agent's words; a baseline's is its call, by its lab, and one sent with no why goes by its variant. */
export const ideaTitleOf = (idea: ExperimentIdea): string =>
	idea.why ??
	(isBaselineIdea(idea)
		? `The recorded call · ${idea.cases[0]?.lab}`
		: (idea.cases[0]?.variant ?? ""));

const isBaselineIdea = (idea: ExperimentIdea): boolean =>
	idea.cases[0]?.rounds[0]?.baseline === true;
