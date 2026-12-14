// What the navigation, the Overview and an opened idea draw alike (ideas-and-judge#1265): the mark of where an idea
// stands, its name, and who judged it. All of it is read from `ideasOf`.
import type { ExperimentIdea, IdeaStanding } from "@graph-bench/contracts";
import { momentOf, momentWordsOf, wholeMomentOf } from "../lib/local-time";

const CHIP_LOOKS: Record<IdeaStanding, string> = {
	baseline: "base",
	next: "next",
	dropped: "drop",
	kept: "kept",
	"to confirm": "confirm",
	"your call": "call",
};

/** What each standing means, to someone who did not write it. */
export const STANDING_WORDS: Record<IdeaStanding, string> = {
	baseline: "the original context",
	next: "the agent goes on from it",
	dropped: "the agent gave it up",
	kept: "kept, with your yes",
	"to confirm": "the agent would keep it, on your yes",
	"your call": "waits for your answer",
};

/** The idea's standing as a chip; with no verdict nothing: that its tries are being sent is said where their time stands. */
export function StandingChip(props: { idea: ExperimentIdea }) {
	const { standing } = props.idea;
	if (!standing) return null;
	return (
		<span
			className={`xchip ${CHIP_LOOKS[standing]}`}
			title={STANDING_WORDS[standing]}
			data-testid="idea-standing"
			data-component="experiment-verdict-chip"
		>
			{standing}
		</span>
	);
}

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
 * When a row's newest round started, the time the order goes by; while a try of it is being sent, that. Where the list
 * is narrow another day goes without its time.
 */
export function SentAt(props: LastSent) {
	const { day, time } = momentOf(props.at);
	const sending = isSending(props);
	return (
		<time
			className={day && !sending ? "r sent other-day" : "r sent"}
			dateTime={props.at}
			title={`last sent ${wholeMomentOf(props.at)}`}
			data-testid="sent-at"
		>
			{sending ? (
				SENDING
			) : (
				<>
					{day && <span>{day} </span>}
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

/** The agent's words as a sentence another can follow: a stop unless they end with one. */
export const sentenceOf = (words: string): string =>
	/[.!?…:]$/.test(words.trim()) ? words.trim() : `${words.trim()}.`;

/** What the agent asked the person on the idea, and their answer. */
export function AnsweredAsks(props: { idea: ExperimentIdea }) {
	return props.idea.asked?.map((each) => (
		<span className="xline mu" key={each.question} data-testid="idea-answer">
			asked: {each.question} you, <Moment at={each.at} what="answered" />: “
			{each.words}”
		</span>
	));
}

const isBaselineIdea = (idea: ExperimentIdea): boolean =>
	idea.cases[0]?.rounds[0]?.baseline === true;

export function JudgedMark(props: { idea: ExperimentIdea }) {
	const { judged } = props.idea;
	if (!judged) return null;
	return (
		<span
			className="xself"
			title={
				judged === "self-judged"
					? "a check on one of its versions has no grade by anyone but the main agent"
					: "its replies were graded by someone who may have known which version each was"
			}
			data-testid="idea-judged"
			data-component="experiment-self-judged"
		>
			{judged}
		</span>
	);
}
