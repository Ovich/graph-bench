// Where a case was recorded, as somebody reads it (runs-cases-waves#D6): over its name, whose conversation it is of, how
// long that is and when; under its name, the turn it was taken at and what was said there.
import type { CaseRecorded } from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { Explained } from "../lib/explained";
import { FactsTip } from "../lib/facts-tip";
import { dayOf, dayTimeOf } from "./verdict-figures";
import "./case-recorded.css";

/** `Electrician to network engineer · 11 turns · recorded 23 Dec`; with no name for it, what it opens on. */
export const CaseConversation = ({
	recorded,
	isToReplay,
}: {
	recorded: CaseRecorded;
	/** No replay of it was asked for yet. */
	isToReplay?: boolean;
}) => (
	<p className="case-conversation">
		{recorded.title ? (
			<b title={recorded.title}>{recorded.title}</b>
		) : (
			<span className="opens" title={recorded.opens}>
				“{recorded.opens}”
			</span>
		)}
		<span>
			{recorded.turns ? `· ${countOf(recorded.turns, "turn")} ` : ""}· recorded{" "}
			{dayOf(recorded.at)}
			{isToReplay && " · not replayed yet"}
		</span>
	</p>
);

/** `turn 7: “From 2 February, I have a month to serve.”` */
const saidWordsOf = ({ turn, said }: CaseRecorded): string =>
	`${turn ? `turn ${turn}: ` : ""}“${said}”`;

/** Over what a case was answered: `Electrician to network engineer · turn 7: “From 2 February, I have a month to serve.”` */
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

/** `turn 7: “From 2 February, I have a month to serve.”`; pressed, the case's first pair. None where its conversation is
 * already known by those words. */
export function CaseSaid(props: {
	recorded: CaseRecorded;
	/** None where there is no pair to open yet. */
	onPress?: () => void;
}) {
	const { title, opens, said, turn, turns, at } = props.recorded;
	if (!said || (!title && said === opens)) return null;
	const words = saidWordsOf(props.recorded);
	return (
		<Explained
			className="case-said"
			says={
				<FactsTip
					component="CaseTip"
					title={[title, turn && `turn ${turn}`].filter(Boolean).join(" · ")}
					facts={[
						{ name: "said", says: `“${said}”` },
						{
							name: "conversation",
							says: `${turns ? `${countOf(turns, "turn")}, ` : ""}recorded ${dayTimeOf(at)}`,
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
