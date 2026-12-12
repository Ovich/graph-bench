// The experiment's whole history in full (ideas-and-judge#1265): what waits for the person first, then newest first,
// the words they gave unasked where they came. No variant, call, try or cost: an entry opens its idea.
import type {
	ExperimentDetail,
	ExperimentIdea,
	PersonWords,
} from "@graph-bench/contracts";
import { localTimeOf } from "../lib/local-time";
import { PROPOSAL_WORDS } from "./experiment-words";
import {
	AnsweredAsks,
	IdeaMark,
	ideaTitleOf,
	isBaselineIdea,
	JudgedMark,
	sentenceOf,
} from "./idea-parts";

type Entry =
	| { at: string; idea: ExperimentIdea }
	| (PersonWords & { idea?: undefined });

/** The ideas and the person's unasked words on one line of time, an idea that is their call before the rest. */
function entriesOf(experiment: ExperimentDetail, ideas: ExperimentIdea[]) {
	const steering = experiment.personWords.filter(
		(words) => words.on === "answer" && words.asked === undefined,
	);
	const entries: Entry[] = [
		...ideas.map((idea) => ({ at: idea.at, idea })),
		...steering,
	].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
	const isCall = (entry: Entry) => entry.idea?.standing === "your call";
	return [
		...entries.filter(isCall),
		...entries.filter((entry) => !isCall(entry)),
	];
}

export function ExperimentOverview(props: {
	experiment: ExperimentDetail;
	ideas: ExperimentIdea[];
	onOpen: (idea: ExperimentIdea) => void;
}) {
	return (
		<section
			className="xover"
			aria-label="overview"
			data-testid="experiment-overview"
			data-component="experiment-overview"
		>
			{entriesOf(props.experiment, props.ideas).map((entry) =>
				entry.idea ? (
					<IdeaEntry
						key={entry.idea.cases[0]?.variant}
						idea={entry.idea}
						onOpen={props.onOpen}
					/>
				) : (
					<div
						className="xentry"
						key={entry.at}
						data-testid="person-steering"
						data-component="experiment-steering"
					>
						<span />
						<span className="xtext mu">you: “{entry.words}”</span>
						<time>{localTimeOf(entry.at, "minutes")}</time>
					</div>
				),
			)}
		</section>
	);
}

function IdeaEntry(props: {
	idea: ExperimentIdea;
	onOpen: (idea: ExperimentIdea) => void;
}) {
	const { idea } = props;
	const found =
		idea.found ?? (isBaselineIdea(idea) ? "Sent as it is." : undefined);
	return (
		<button
			type="button"
			className="xentry open"
			data-testid="overview-entry"
			data-component="experiment-overview-entry"
			onClick={() => {
				// a text being selected is read, not opened
				if (!getSelection()?.toString()) props.onOpen(idea);
			}}
		>
			<span className="xmark">
				<IdeaMark idea={idea} />
			</span>
			<span className="xtext">
				<b>{ideaTitleOf(idea)}</b>
				{found && (
					<span>
						{found}
						<JudgedMark idea={idea} />
					</span>
				)}
				{idea.standing === "your call" && idea.proposed && (
					<span className="xline">
						The agent proposes <b>{PROPOSAL_WORDS[idea.proposed]}</b>.
						{idea.nextMove && ` Then: ${sentenceOf(idea.nextMove)}`}
					</span>
				)}
				{idea.words && idea.proposed && (
					<span className="xline mu">
						you: “{idea.words.words}”{" "}
						<em>agent proposed {PROPOSAL_WORDS[idea.proposed]}</em>
					</span>
				)}
				<AnsweredAsks idea={idea} />
				{idea.status && <span className="mu">{idea.status}</span>}
			</span>
			<time>{localTimeOf(idea.at, "minutes")}</time>
		</button>
	);
}
