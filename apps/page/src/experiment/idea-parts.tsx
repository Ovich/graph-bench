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

/** The same at the head of a row: another day stands over its time. */
export function RowMoment(props: { at: string; what: string }) {
	const { day, time } = momentOf(props.at);
	return (
		<time
			className="moment row"
			dateTime={props.at}
			title={`${props.what} ${wholeMomentOf(props.at)}`}
		>
			{day && <span>{day}</span>}
			<span>{time}</span>
		</time>
	);
}

const SENDING = "sending…";
/** What a list says of when a row was sent. */
export interface LastSent {
	/** When its newest round started. */
	at: string;
	rounds: { sending?: number }[];
}
const isSending = (row: LastSent) => row.rounds.some((round) => round.sending);

/**
 * When a row's newest round started, the time the order goes by; while a try of it is being sent, that. `stacked`:
 * another day stands over its time.
 */
export function SentAt(
	props: LastSent & { stacked?: boolean; timeOnly?: boolean },
) {
	const { day, time } = momentOf(props.at);
	const sending = isSending(props);
	return (
		<time
			className={props.stacked ? "moment row" : "r sent"}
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

/** What that takes for these rows, whole and where the list is narrow, in characters: never less than the word, or the columns would step aside at each send. */
export function sentCharsOf(rows: LastSent[]): {
	whole: number;
	narrow: number;
} {
	const said = rows.map((row): [whole: string, narrow: string] => {
		if (isSending(row)) return [SENDING, SENDING];
		const { day, time } = momentOf(row.at);
		return [day ? `${day} ${time}` : time, day ?? time];
	});
	return {
		whole: Math.max(SENDING.length, ...said.map(([whole]) => whole.length)),
		narrow: Math.max(
			SENDING.length,
			...said.map(([, narrow]) => narrow.length),
		),
	};
}

/** The idea in the agent's words; a baseline's is its call, by its lab, and one sent with no why goes by its variant. */
export const ideaTitleOf = (idea: ExperimentIdea): string =>
	idea.why ??
	(isBaselineIdea(idea)
		? `The recorded call · ${idea.cases[0]?.lab}`
		: (idea.cases[0]?.variant ?? ""));

const isBaselineIdea = (idea: ExperimentIdea): boolean =>
	idea.cases[0]?.rounds[0]?.baseline === true;
