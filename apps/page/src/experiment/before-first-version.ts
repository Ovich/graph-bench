// What an experiment is at before its first version, said in its head's line in one of its three looks: the person's turn,
// what goes on, what is next (runs-cases-waves#D36). Nothing here says that anybody will do something.
import type { OverviewExperiment } from "@graph-bench/contracts";
import { countOf, dollarsOf } from "../lib/amount-words";
import type { GoingOn } from "./now-line";
import { isDoneAt, JUDGING, ORIGINAL_REPLAYS } from "./stage";

/** What the experiment's screen shows while a project has none: its place, empty. */
export const NO_EXPERIMENT: OverviewExperiment = {
	n: 0,
	question: "",
	phase: "running",
	at: "",
	step: "",
	cases: 0,
	recorded: 0,
	spent: 0,
	questions: [],
	versions: [{ name: "original", original: true, commit: "" }],
	comparisons: [],
};

/** The original alone: no version joined yet. */
export const isBeforeFirstVersion = ({
	versions,
}: OverviewExperiment): boolean => versions.every(({ original }) => original);

/** What the original is: the app now, and, with a version beside it, as it was. */
export const originalWordsOf = (experiment: OverviewExperiment): string =>
	isBeforeFirstVersion(experiment)
		? "your app as it is today"
		: "the code as it was";

const originalStageOf = ({ versions }: OverviewExperiment) =>
	versions.find(({ original }) => original)?.stage;

/** Every replay asked of the original is in. */
export function areOriginalReplaysIn(experiment: OverviewExperiment): boolean {
	const stage = originalStageOf(experiment);
	return stage !== undefined && isDoneAt(stage, ORIGINAL_REPLAYS);
}

/** `3 recorded, 1 being played`. */
export const conversationsWordsOf = ({
	recorded,
	playing,
}: OverviewExperiment): string =>
	[
		`${recorded} recorded`,
		playing?.now?.length && `${playing.now.length} being played`,
	]
		.filter(Boolean)
		.join(", ");

function personsTurn(
	yourTurn: NonNullable<OverviewExperiment["yourTurn"]>,
	address: string,
): GoingOn {
	if (yourTurn.kind === "capture")
		return {
			isYourTurn: true,
			what: "Tell your agent it may keep your app's calls whole.",
			far: "The conversations played were kept without them, and none can be replayed.",
			ask: `You may turn on exact capture for this project: ${address}`,
		};
	const { cases, dollars, isSpent } = yourTurn;
	return {
		isYourTurn: true,
		what: `Tell your agent how much ${isSpent ? "more " : ""}it may spend.`,
		far: `Replays run your app again and cost money${
			dollars === undefined
				? ""
				: `: about ${dollarsOf(dollars)} for ${cases === 1 ? "this case" : `these ${countOf(cases, "case")}`}`
		}.`,
		// how much is the person's to write
		ask: `You may spend up to $… to replay the original: ${address}`,
	};
}

/** Said while nothing is at work on it and nothing is played. */
export function beforeFirstVersion(
	experiment: OverviewExperiment,
	address: string,
): GoingOn | undefined {
	if (experiment === NO_EXPERIMENT)
		return {
			isYourTurn: true,
			what: "Tell your agent what should get better in your app.",
			far: "Such as “the bot should say when the order arrives”.",
			ask: "Use graph-bench to make this better in my app: …",
		};
	const { recorded, cases, questions, yourTurn, nextToCome, noCase } =
		experiment;
	if (yourTurn) return personsTurn(yourTurn, address);
	if (!recorded)
		return {
			what: "Experiment opened",
			far: noCase
				? "No case yet."
				: "No conversation yet. They come from your app, played by your agent or used by you.",
		};
	if (areOriginalReplaysIn(experiment)) {
		if (!questions.length)
			return {
				what: "Next: the questions to judge by",
				far: "Your agent writes them from the answers below. You can read them and change them.",
			};
		const { at, done = 0, of = 0 } = originalStageOf(experiment) ?? {};
		if (!nextToCome && at === JUDGING && done < of)
			return {
				what: "Judging stopped",
				far: `${done} of ${countOf(of, "judgment")}`,
			};
		return nextToCome
			? {
					what: `Done: the original is judged on ${countOf(cases || recorded, "case")}`,
					far: `Next is ${nextToCome}: one change.`,
				}
			: undefined;
	}
	const fresh = recorded - cases;
	return fresh > 0
		? { what: countOf(fresh, "new case"), far: "not replayed yet" }
		: undefined;
}
