// Where a case was recorded, as somebody reads it (runs-cases-waves#D6): over its name, what it opens with, how
// many runs its thread has and when; under its name, which of them it is and what was said there.
import type { CaseRecorded } from "@graph-bench/contracts";
import { Explained } from "../lib/explained";
import { FactsTip } from "../lib/facts-tip";
import { dayOf, dayTimeOf } from "./verdict-figures";
import "./case-recorded.css";

/** Of a thread of one run there is nothing to say. */
const threadOf = ({ turn, turns = 0 }: CaseRecorded) =>
	turns > 1
		? {
				runs: `${turns} runs in its thread`,
				...(turn ? { nth: `run ${turn} of its thread` } : {}),
			}
		: undefined;

/** `Electrician to network engineer · 11 runs in its thread · recorded 23 Dec`; with no name for it, what it opens on. */
export const CaseConversation = ({
	recorded,
	isToReplay,
}: {
	recorded: CaseRecorded;
	/** No replay of it was asked for yet. */
	isToReplay?: boolean;
}) => {
	const thread = threadOf(recorded);
	return (
		<p className="case-conversation">
			{recorded.title ? (
				<b title={recorded.title}>{recorded.title}</b>
			) : (
				<span className="opens" title={recorded.opens}>
					“{recorded.opens}”
				</span>
			)}
			<span>
				{thread && `· ${thread.runs} `}· recorded {dayOf(recorded.at)}
				{isToReplay && " · not replayed yet"}
			</span>
		</p>
	);
};

/** `run 7 of its thread: “From 2 February, I have a month to serve.”` */
const saidWordsOf = (recorded: CaseRecorded): string =>
	[threadOf(recorded)?.nth, `“${recorded.said}”`].filter(Boolean).join(": ");

/** Over what a case was answered: `Electrician to network engineer · run 7 of its thread: “From 2 February, I have a month to serve.”` */
export function CaseAsked({ recorded }: { recorded: CaseRecorded }) {
	if (!recorded.said) return null;
	const words = [recorded.title, saidWordsOf(recorded)]
		.filter(Boolean)
		.join(" · ");
	return (
		<p className="asked" title={words}>
			{words}
		</p>
	);
}

/** `run 7 of its thread: “From 2 February, I have a month to serve.”`; pressed, the case's first pair. None where it is
 * already known by those words. */
export function CaseSaid(props: {
	recorded: CaseRecorded;
	/** None where there is no pair to open yet. */
	onPress?: () => void;
}) {
	const { title, opens, said, at } = props.recorded;
	const thread = threadOf(props.recorded);
	if (!said || (!title && said === opens)) return null;
	const words = saidWordsOf(props.recorded);
	return (
		<Explained
			className="case-said"
			says={
				<FactsTip
					component="CaseTip"
					title={[title, thread?.nth].filter(Boolean).join(" · ")}
					facts={[
						{ name: "said", says: `“${said}”` },
						{
							name: "recorded",
							says: [dayTimeOf(at), thread?.runs].filter(Boolean).join(" · "),
						},
					]}
				/>
			}
			{...(props.onPress ? { onPress: props.onPress } : {})}
		>
			{words}
		</Explained>
	);
}
