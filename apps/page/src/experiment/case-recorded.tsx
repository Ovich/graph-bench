// The run of a case, as somebody reads it (runs-cases-waves#D6): over its name, what it should show, else what its run opens
// with, how many runs its thread has and when; under its name, which of them it is and what came in there.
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

/** The run a case is an input of, opened in Runs. */
export const CaseRun = ({ run }: { run: string }) => (
	<a
		className="case-run"
		href={`#${run}`}
		title={`the run this case is taken from, gbench://${run}: press to open it in Runs`}
		data-component="CaseRun"
	>
		{run}
	</a>
);

/** `A refund the rules forbid · 11 runs in its thread · recorded 23 Dec`; with nothing it should show, what it opens on. */
export const CaseTitle = ({
	shows,
	recorded,
	run,
	isToReplay,
}: {
	shows?: string | undefined;
	recorded: CaseRecorded;
	run?: string | undefined;
	/** No replay of it was asked for yet. */
	isToReplay?: boolean;
}) => {
	const thread = threadOf(recorded);
	const titled = shows ?? recorded.title;
	return (
		<p className="case-title">
			{titled ? (
				<b title={titled}>{titled}</b>
			) : (
				<span className="opens" title={recorded.opens}>
					“{recorded.opens}”
				</span>
			)}
			<span>
				{thread && `· ${thread.runs} `}· recorded {dayOf(recorded.at)}
				{run && (
					<>
						{" · "}
						<CaseRun run={run} />
					</>
				)}
				{isToReplay && " · not replayed yet"}
			</span>
		</p>
	);
};

/** `run 7 of its thread: “From 2 February, I have a month to serve.”` */
const saidWordsOf = (recorded: CaseRecorded): string =>
	[threadOf(recorded)?.nth, `“${recorded.said}”`].filter(Boolean).join(": ");

/** Over what a case was answered: `A refund the rules forbid · run 7 of its thread: “From 2 February, I have a month to serve.”` */
export function CaseAsked(props: {
	shows?: string | undefined;
	recorded: CaseRecorded;
}) {
	const { recorded, shows = recorded.title } = props;
	if (!recorded.said) return null;
	const words = [shows, saidWordsOf(recorded)].filter(Boolean).join(" · ");
	return (
		<p className="asked" title={words}>
			{words}
		</p>
	);
}

/** Whether what came in is said under the name: not where the case is already known by those words. */
export const isSaidUnder = (
	recorded: CaseRecorded,
	shows: string | undefined,
): boolean =>
	Boolean(recorded.said) &&
	(Boolean(shows ?? recorded.title) || recorded.said !== recorded.opens);

/** `run 7 of its thread: “From 2 February, I have a month to serve.”`; pressed, the case's first pair. None where it is
 * already known by those words. */
export function CaseSaid(props: {
	shows?: string | undefined;
	recorded: CaseRecorded;
	/** None where there is no pair to open yet. */
	onPress?: () => void;
}) {
	const { said, at } = props.recorded;
	const title = props.shows ?? props.recorded.title;
	const thread = threadOf(props.recorded);
	if (!isSaidUnder(props.recorded, props.shows)) return null;
	const words = saidWordsOf(props.recorded);
	return (
		<Explained
			className="case-said"
			says={
				<FactsTip
					component="CaseTip"
					title={[title, thread?.nth].filter(Boolean).join(" · ")}
					facts={[
						{ name: "input", says: `“${said}”` },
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
