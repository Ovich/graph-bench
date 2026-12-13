// What the navigation, the Overview and an opened idea draw alike (ideas-and-judge#1265): the mark of where an idea
// stands, its name, and who judged it. All of it is read from `ideasOf`.
import type { ExperimentIdea, IdeaStanding } from "@graph-bench/contracts";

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

/** The idea's standing as a chip; with no verdict nothing, but for tries being sent. */
export function StandingChip(props: { idea: ExperimentIdea }) {
	const { standing, status } = props.idea;
	if (!standing && status !== "sending") return null;
	return (
		<span
			className={`xchip ${standing ? CHIP_LOOKS[standing] : "sending"}`}
			title={standing && STANDING_WORDS[standing]}
			data-testid="idea-standing"
			data-component="experiment-verdict-chip"
		>
			{standing ?? "sending"}
		</span>
	);
}

/** The chip of the idea's verdict; with none, a quiet dot that moves while its tries are sent. */
export function IdeaMark(props: { idea: ExperimentIdea }) {
	const { standing, status } = props.idea;
	if (standing)
		return (
			<span
				className={`xchip ${CHIP_LOOKS[standing]}`}
				data-testid="idea-standing"
				data-component="experiment-verdict-chip"
			>
				{standing}
			</span>
		);
	return (
		<i
			className={status === "sending" ? "xdot live" : "xdot"}
			role="img"
			aria-label={status}
			title={status}
		/>
	);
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
			asked: {each.question} you: “{each.words}”
		</span>
	));
}

export const isBaselineIdea = (idea: ExperimentIdea): boolean =>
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
