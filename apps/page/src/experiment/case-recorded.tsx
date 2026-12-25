// The run of a case, as somebody reads it (runs-cases-waves#D6): beside its name the link that opens it in Runs; under its
// name what it should show and what came in there, in one line; which run of its thread it is, and when, on its tooltip.
import type { CaseRecorded } from "@graph-bench/contracts";
import { Explained } from "../lib/explained";
import { FactsTip } from "../lib/facts-tip";
import { dayTimeOf } from "./verdict-figures";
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
		run {run.slice(run.lastIndexOf("/") + 1)}
	</a>
);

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

/** Under a case's name: `A refund the rules forbid · “From 2 February, I have a month to serve.”`; pressed, its first pair. */
export function CaseTold(props: {
	shows?: string | undefined;
	recorded: CaseRecorded | undefined;
	/** None where there is no pair to open yet. */
	onPress?: (() => void) | undefined;
}) {
	const { recorded, shows = recorded?.title } = props;
	if (!recorded)
		return shows ? (
			<p className="case-told" title={shows}>
				{shows}
			</p>
		) : null;
	const { said = recorded.opens, at } = recorded;
	const thread = threadOf(recorded);
	return (
		<Explained
			className="case-told"
			says={
				<FactsTip
					component="CaseTip"
					title={shows ?? "This case"}
					facts={[
						...(said ? [{ name: "input", says: `“${said}”` }] : []),
						{
							name: "recorded",
							says: [dayTimeOf(at), thread?.nth, thread?.runs]
								.filter(Boolean)
								.join(" · "),
						},
					]}
				/>
			}
			{...(props.onPress ? { onPress: props.onPress } : {})}
		>
			{[shows, said && `“${said}”`].filter(Boolean).join(" · ")}
		</Explained>
	);
}
