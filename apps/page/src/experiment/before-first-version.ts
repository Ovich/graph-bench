// What an experiment is at before its first version, said in its head's line in one of its three looks: the person's turn,
// what goes on, what is next (runs-cases-waves#D36). Nothing here says that anybody will do something.
import type { OverviewExperiment } from "@graph-bench/contracts";
import { CENT, countOf, estimateOf } from "../lib/amount-words";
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

/** What the original is, before a version and beside it. */
export const ORIGINAL_WORDS = "your app as it is today";

/** The runs of the app come in as cases: until the stretch is over. */
export const isRecordingAt = (
	{ playing }: OverviewExperiment,
	now: number,
): boolean =>
	playing !== undefined && !(playing.until && Date.parse(playing.until) <= now);

const originalStageOf = ({ versions }: OverviewExperiment) =>
	versions.find(({ original }) => original)?.stage;

/** Every replay asked of the original is in. */
export function areOriginalReplaysIn(experiment: OverviewExperiment): boolean {
	const stage = originalStageOf(experiment);
	return stage !== undefined && isDoneAt(stage, ORIGINAL_REPLAYS);
}

const originalReplaysOf = (experiment: OverviewExperiment): number =>
	originalStageOf(experiment)?.times?.find(({ at }) => at === ORIGINAL_REPLAYS)
		?.of ?? 0;

/** `judged on 3 of 3 cases`. */
export const judgedWordsOf = ({
	cases,
	recorded,
}: Pick<OverviewExperiment, "cases" | "recorded">): string =>
	`judged on ${cases || recorded} of ${countOf(recorded, "case")}`;

/** `2 recorded, 1 running`. */
export const recordedWordsOf = ({
	recorded,
	playing,
}: OverviewExperiment): string =>
	[
		`${recorded} recorded`,
		playing?.now?.length && `${playing.now.length} running`,
	]
		.filter(Boolean)
		.join(", ");

/** `2 cases, 1 running`. */
export const recordingWordsOf = ({
	recorded,
	playing,
}: OverviewExperiment): string =>
	[
		countOf(recorded, "case"),
		...(playing?.now?.length ? [`${playing.now.length} running`] : []),
	].join(", ");

function personsTurn(
	yourTurn: NonNullable<OverviewExperiment["yourTurn"]>,
	/** `3 cases`. */
	recorded: string,
): GoingOn {
	if (yourTurn.kind === "capture")
		return {
			isYourTurn: true,
			what: "Tell your agent it may keep your app's calls whole.",
			far: "What was recorded was kept without them, and none can be replayed.",
			ask: { sentence: "You may turn on exact capture for this project" },
			// it is asked for only while no run came in as a case
			row: "no case yet, waiting for your yes",
		};
	const { cases, dollars, isSpent } = yourTurn;
	return {
		isYourTurn: true,
		what: `Tell your agent how much ${isSpent ? "more " : ""}it may spend.`,
		far: `Replays run your app again and cost money${
			dollars === undefined
				? ""
				: `: ${dollars < CENT ? "" : "about "}${estimateOf(dollars)} for ${cases === 1 ? "this case" : `these ${countOf(cases, "case")}`}`
		}.`,
		// how much is the person's to write
		ask: { sentence: "You may spend up to $… to replay the original" },
		row: `${recorded}, waiting for a budget`,
	};
}

/** The budget the first version's line was refused for want of, `$2.40` where the bench says how much; none otherwise. */
export function budgetAwaited({
	stage,
}: OverviewExperiment): { dollars?: string } | undefined {
	const { who, next = "" } = stage?.halt ?? {};
	const found =
		who === "person" ? /\bbudget (?:(\d[\d.]*)|<)/.exec(next) : null;
	return found ? (found[1] ? { dollars: `$${found[1]}` } : {}) : undefined;
}

/** What only the person can give, said before anything at rest. */
export function personsTurnIn(
	experiment: OverviewExperiment,
): GoingOn | undefined {
	const { yourTurn, stage, nextToCome = "v1" } = experiment;
	if (yourTurn)
		return personsTurn(yourTurn, countOf(experiment.recorded, "case"));
	if (stage?.halt?.who !== "person") return undefined;
	const budget = budgetAwaited(experiment);
	if (!budget)
		return {
			isYourTurn: true,
			what: "Your agent waits for your yes.",
			far: stage.halt.cause,
			row: "waiting for your yes",
		};
	const { dollars } = budget;
	return {
		isYourTurn: true,
		what: `Tell your agent how much ${dollars ? "more " : ""}it may spend.`,
		far: `${nextToCome} waits: its replays need a budget${dollars ? ` of ${dollars}` : ""}.`,
		ask: { sentence: `You may spend up to $… to try ${nextToCome}` },
		// the turn is v1's, on its own row
		row: judgedWordsOf(experiment),
		turnOf: nextToCome,
	};
}

/** Said while nothing is at work on it, nothing is played and nobody's turn is awaited. */
export function beforeFirstVersion(
	experiment: OverviewExperiment,
): GoingOn | undefined {
	if (experiment === NO_EXPERIMENT)
		return {
			isYourTurn: true,
			what: "Tell your agent what should get better in your app.",
			far: "Such as “the bot should say when the order arrives”.",
			ask: { sentence: "Use graph-bench to make this better in my app: …" },
			row: "waits for what should get better",
		};
	const { recorded, cases, questions, nextToCome, noCase } = experiment;
	if (!recorded)
		return {
			what: "Experiment opened",
			row: "no case yet",
			far: noCase
				? "No case yet."
				: "No case yet. A case is one recorded run of your app, started by your agent or by you.",
		};
	if (areOriginalReplaysIn(experiment)) {
		if (!questions.length)
			return {
				what: "Next: the rubric",
				far: "Your agent writes the criteria from the outputs below. You can read them and change them.",
				row: `${countOf(originalReplaysOf(experiment), "replay")}, no rubric yet`,
			};
		const { at, done = 0, of = 0 } = originalStageOf(experiment) ?? {};
		if (!nextToCome && at === JUDGING && done < of)
			return {
				what: "Judging stopped",
				far: `${done} of ${countOf(of, "replay")} judged`,
				row: `judging stopped: ${done} of ${countOf(of, "replay")} judged`,
			};
		return nextToCome
			? {
					what: `Done: the original is judged on ${countOf(cases || recorded, "case")}.`,
					far: `Next is ${nextToCome}: your agent makes one change.`,
					row: judgedWordsOf(experiment),
				}
			: undefined;
	}
	const fresh = recorded - cases;
	return fresh > 0
		? {
				what: countOf(fresh, "new case"),
				far: "not replayed yet",
				row: `${countOf(fresh, "new case")}, not replayed yet`,
			}
		: undefined;
}
