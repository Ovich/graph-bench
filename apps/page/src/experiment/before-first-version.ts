// What an experiment is at before its first version, said in its head's line in one of its three looks: the person's turn,
// what goes on, what is next (runs-cases-waves#D36). Nothing here says that anybody will do something.
import type {
	ExperimentSetup,
	OverviewExperiment,
	OverviewVersion,
} from "@graph-bench/contracts";
import { CENT, countOf, estimateOf, smallWordOf } from "../lib/amount-words";
import {
	casesWithNoRun,
	NO_RUN,
	noRunWordsOf,
	standsOnRuns,
} from "./listed-cases";
import type { GoingOn } from "./now-line";
import { isDoneAt, JUDGING, ORIGINAL_REPLAYS, shortCauseOf } from "./stage";

/** What the experiment's screen shows while a project has none: its place, empty. */
export const NO_EXPERIMENT: OverviewExperiment = {
	n: 0,
	question: "",
	phase: "running",
	at: "",
	step: "",
	cases: 0,
	recorded: 0,
	everyCase: [],
	spent: 0,
	questions: [],
	versions: [{ name: "original", original: true, commit: "" }],
	comparisons: [],
};

/** The project's first, drafted: what the same screen shows of it until it opens. Without its goal there is none yet. */
export const draftedFirst = ({
	goal,
	graph,
	at,
}: ExperimentSetup): OverviewExperiment =>
	goal ? { ...NO_EXPERIMENT, question: goal, step: graph, at } : NO_EXPERIMENT;

/** The original alone: no version joined yet. */
export const isBeforeFirstVersion = ({
	versions,
}: OverviewExperiment): boolean => versions.every(({ original }) => original);

/** As many cases or fewer are run whole at once (gbench's your-turn.ts, `isWorthRehearsing`). */
const REHEARSED_ON = 3;

/** Programs alone decide nothing a judge could get wrong; a short list is no part of a longer one. None written yet: it may be. */
const isWorthRehearsing = ({
	everyCase,
	questions,
}: OverviewExperiment): boolean =>
	(!everyCase.length || everyCase.length > REHEARSED_ON) &&
	(!questions.length ||
		questions.some(({ grader }) => grader !== "programmatic"));

/**
 * The experiment itself is being tried before any version is: from its opening, whatever is looked at meanwhile, until the
 * original has run on every case.
 */
export function isRehearsal(experiment: OverviewExperiment): boolean {
	const { n, versions, everyCase, recorded, phase } = experiment;
	if (!n || phase !== "running" || !isBeforeFirstVersion(experiment))
		return false;
	const its = versions[0]?.stands;
	// where it stands isn't said: nothing to go by
	if (!its && (everyCase.length || recorded)) return false;
	const stands = standsOnRuns(its, everyCase);
	const left = stands.filter((each) => each === "not tried").length;
	return left === stands.length ? isWorthRehearsing(experiment) : left > 0;
}

/** ` on 3 of 14 cases`: the part a rehearsal takes. */
export function rehearsedOn({
	versions,
	everyCase,
}: OverviewExperiment): string {
	const stands = standsOnRuns(versions[0]?.stands, everyCase);
	const tried = stands.filter((each) => each !== "not tried").length;
	return tried ? ` on ${tried} of ${countOf(stands.length, "case")}` : "";
}

/** No version judged yet, whatever was tried. */
export const isBeforeFirstResult = ({
	versions,
	comparisons,
}: OverviewExperiment): boolean =>
	!versions.some(
		({ original, result }) =>
			!original &&
			comparisons.some(({ n, judgedAt }) => n === result && judgedAt),
	);

/** What the original is, before a version and beside it: the app goes on, its commit doesn't. */
export const originalWordsOf = ({
	commit,
}: Pick<OverviewVersion, "commit">): string =>
	`your app when this started${commit && ` · ${commit.slice(0, 7)}`}`;

/** The version tried last; the original before any. */
const newestOf = ({ versions }: OverviewExperiment): OverviewVersion =>
	versions.at(-1) ?? { name: "original", original: true, commit: "" };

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

/** Cases of the list wait for the run that fills them, before anything is replayed. */
function runsToCome(experiment: OverviewExperiment): GoingOn | undefined {
	const { recorded, everyCase, unnamed } = experiment;
	if (!isFillingCases(experiment)) return undefined;
	const what = unnamed?.running
		? "Recording: a run for each case"
		: "Next: a run for each case";
	const listed = countOf(everyCase.length, "case");
	const filled = `${recorded} of ${listed} ${recorded === 1 ? "has" : "have"}`;
	const open = casesWithNoRun(experiment).map((each) => each.case);
	const budget = budgetToCome(experiment);
	if (unnamed) {
		const threads = countOf(unnamed.count, recorded ? "more thread" : "thread");
		const running = unnamed.running
			? `, ${smallWordOf(unnamed.running)} running now`
			: "";
		return {
			what,
			far: `${recorded ? `${filled} one` : `${listed} in the list`}. ${threads} recorded since it opened${running}, ${recorded ? "not" : "none"} named yet: your agent names them.${budget}`,
			row: `${recorded ? `${filled} a run` : listed}, ${noRunWordsOf(experiment)}`,
		};
	}
	if (!recorded)
		return {
			what,
			far: `${listed} in the list, ${NO_RUN}.`,
			row: `${listed}, ${NO_RUN}`,
		};
	return {
		what,
		far: `${filled} one. No run yet: ${namesOf(open)}.${budget}`,
		row: `${filled} a run`,
	};
}

/** Cases still wait for their run and nothing was asked of the others. */
const isFillingCases = (experiment: OverviewExperiment): boolean =>
	!experiment.cases && casesWithNoRun(experiment).length > 0;

/** ` Then a budget: about $0.02 for these 2 cases so far.`: the price of all of them is known once each has its run. */
function budgetToCome({ yourTurn }: OverviewExperiment): string {
	if (yourTurn?.kind !== "budget") return "";
	return ` Then a budget${pricedWords(yourTurn, " so far")}.`;
}

/** `: about $0.02 for these 3 cases`. */
const pricedWords = (
	{ cases, dollars }: { cases: number; dollars?: number },
	soFar = "",
): string =>
	dollars === undefined
		? ""
		: `: ${dollars < CENT ? "" : "about "}${estimateOf(dollars)} for ${cases === 1 ? "this case" : `these ${countOf(cases, "case")}`}${soFar}`;

/** `refund-refused, long-document and 4 more`: a line has room for three. */
function namesOf(names: readonly string[]): string {
	const shown = names.length > 3 ? names.slice(0, 2) : names;
	const more = names.length - shown.length;
	return `${shown.join(", ")}${more ? ` and ${more} more` : ""}`;
}

function personsTurn(
	yourTurn: NonNullable<OverviewExperiment["yourTurn"]>,
	/** `3 cases`, `3 of 12 cases`: those its replays are of. */
	waiting: string,
): GoingOn {
	if (yourTurn.kind === "capture")
		return {
			isYourTurn: true,
			what: "Tell your agent it may keep your app's calls whole.",
			far: "What was recorded was kept without them, and none can be replayed.",
			ask: { sentence: "You may turn on exact capture for this project" },
			// it is asked for only while no run fills a case
			row: `${NO_RUN}, waiting for your yes`,
		};
	const { isSpent } = yourTurn;
	return {
		isYourTurn: true,
		what: `Tell your agent how much ${isSpent ? "more it may spend today" : "it may spend a day"}.`,
		far: `Replays run your app again and cost money${pricedWords(yourTurn)}.`,
		// how much is the person's to write
		ask: {
			sentence: isSpent
				? "You may spend $… more today, to replay the original"
				: "You may spend up to $… a day",
		},
		row: `${waiting}, waiting for a budget`,
	};
}

/** The budget a version's line was refused for want of, `$2.40` where it is today's extension; none where the original's own
 * replays wait for it. */
export function budgetAwaited({
	stage,
	yourTurn,
}: OverviewExperiment): { dollars?: string } | undefined {
	if (yourTurn) return undefined;
	const { who, next = "" } = stage?.halt ?? {};
	const found =
		who === "person" ? /\bbudget (?:--extend (\d[\d.]*)|\d)/.exec(next) : null;
	return found ? (found[1] ? { dollars: `$${found[1]}` } : {}) : undefined;
}

/** What only the person can give, said before anything at rest. */
export function personsTurnIn(
	experiment: OverviewExperiment,
): GoingOn | undefined {
	const { yourTurn, stage, cases, recorded } = experiment;
	// a first budget keeps nothing waiting while cases have no run
	if (
		yourTurn?.kind === "budget" &&
		!yourTurn.isSpent &&
		isFillingCases(experiment)
	)
		return undefined;
	if (yourTurn)
		return personsTurn(
			yourTurn,
			`${cases && cases < recorded ? `${cases} of ` : ""}${countOf(recorded, "case")}`,
		);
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
	const what = `Tell your agent how much ${dollars ? "more it may spend today" : "it may spend a day"}.`;
	const needs = dollars ? `an extension of ${dollars} today` : "a daily budget";
	if (!isBeforeFirstVersion(experiment))
		return {
			isYourTurn: true,
			what,
			far: `The next replays need ${needs}.`,
			ask: {
				sentence: dollars
					? "You may spend $… more today, to go on"
					: "You may spend up to $… a day",
			},
		};
	const { nextToCome = "v1" } = experiment;
	return {
		isYourTurn: true,
		what,
		far: `${nextToCome} waits: its replays need ${needs}.`,
		ask: {
			sentence: dollars
				? `You may spend $… more today, to try ${nextToCome}`
				: "You may spend up to $… a day",
		},
		// the turn is v1's, on its own row
		row: judgedWordsOf(experiment),
		turnOf: nextToCome,
	};
}

/** Over: what it came to, where a version was judged. */
export function endedWords(
	experiment: OverviewExperiment,
	done: Pick<GoingOn, "what" | "figures"> | undefined,
): GoingOn {
	const { name, original } = newestOf(experiment);
	if (done)
		return {
			what: `Ended: ${done.what}`,
			...(done.figures ? { figures: done.figures } : {}),
			far: "",
		};
	if (!isBeforeFirstResult(experiment)) return { what: "Ended", far: "" };
	return {
		what: "Ended",
		far: original ? "No version was tried." : `${name} was not judged.`,
		row: "ended, no version tried",
	};
}

/** Said until a first version is judged, while nothing is at work on it and nobody's turn is awaited: there
 * is always something, so that the line never leaves. */
export function beforeFirstResult(experiment: OverviewExperiment): GoingOn {
	if (!experiment.n && !experiment.at)
		return {
			isYourTurn: true,
			what: "Tell your agent what should get better in your app.",
			far: "Such as “the bot should say when the order arrives”.",
			ask: { sentence: "Use graph-bench to make this better in my app: …" },
			row: "waits for what should get better",
		};
	if (experiment.n === NO_EXPERIMENT.n)
		return {
			what: "Experiment drafted",
			far: "Your agent opens it next.",
			row: "drafted, not opened yet",
		};
	const { recorded, questions, cases } = experiment;
	// with no rubric a version may come next too, the original replayed alone
	const nextToCome = questions.length ? experiment.nextToCome : undefined;
	const toCome = runsToCome(experiment);
	if (toCome) return toCome;
	if (!recorded)
		return {
			what: "Experiment opened",
			row: "no case yet",
			far: "No case yet. A case is one input to your graph, by its name in the experiment's file.",
		};
	const stopped = stoppedByAgents(experiment);
	if (stopped)
		return {
			...stopped,
			row: nextToCome ? judgedWordsOf(experiment) : "stopped",
		};
	if (nextToCome && isRehearsal(experiment) && areOriginalReplaysIn(experiment))
		return {
			what: `The original is judged against itself${rehearsedOn(experiment)}.`,
			far: "Your agent has the cases, the criteria and the judging checked, and corrects them.",
			row: judgedWordsOf(experiment),
		};
	if (nextToCome)
		return {
			what: `Done: the original is judged on ${countOf(cases || recorded, "case")}.`,
			far: `Next is ${nextToCome}: your agent makes one change.`,
			row: judgedWordsOf(experiment),
		};
	return isBeforeFirstVersion(experiment)
		? originalAtRest(experiment)
		: versionAtRest(experiment);
}

/** A line stopped, its cause what the agent looks at; none where that was a budget given since: nothing stands in its way. */
export function stoppedByAgents({
	stage,
}: OverviewExperiment): GoingOn | undefined {
	const { cause, next } = stage?.halt ?? {};
	if (!cause || (!next && /\bbudget\b/.test(cause))) return undefined;
	return {
		what: "Stopped",
		// `v1 stopped, 3 replays in a row failed`: said once
		far: shortCauseOf(cause).replace(/^\S+ stopped, /, ""),
	};
}

/** A version was judged and nothing else can be said of the newest result: its rubric changed since. */
export function afterFirstResult({ versions }: OverviewExperiment): GoingOn {
	return versions.some(({ earlierQuestions }) => earlierQuestions)
		? {
				what: "The rubric changed",
				far: "The results below are on the earlier one. Next: judging on the new one.",
			}
		: {
				what: `Done: ${versions.findLast(({ result }) => result)?.name ?? "a version"} is judged.`,
				far: "",
			};
}

/** The original's replays, or their judging, not begun or left part way. */
function originalAtRest(experiment: OverviewExperiment): GoingOn {
	const { recorded, cases, questions } = experiment;
	const partWay = leftPartWay(originalStageOf(experiment), "the original's");
	if (partWay) return partWay;
	if (!areOriginalReplaysIn(experiment)) {
		const fresh = recorded - cases;
		const waiting =
			cases && fresh > 0
				? countOf(fresh, "new case")
				: countOf(recorded, "case");
		return {
			what: "Next: the original's replays",
			far: `${waiting} not replayed yet: ${waiting.startsWith("1 ") ? "it" : "each"} is run again through your app as it was when this started.`,
			row: `${waiting}, not replayed yet`,
		};
	}
	const replays = countOf(originalReplaysOf(experiment), "replay");
	return questions.length
		? {
				what: "Next: judging the original",
				far: "The rubric is written, the replays below are not judged yet.",
				row: `${replays}, not judged yet`,
			}
		: {
				what: "Next: the rubric",
				far: "Your agent writes the criteria from the outputs below. You can read them and change them.",
				row: `${replays}, no rubric yet`,
			};
}

/** The same of a version tried, none judged yet. */
function versionAtRest(experiment: OverviewExperiment): GoingOn {
	const { name: version, stage } = newestOf(experiment);
	const partWay = leftPartWay(stage, `${version}'s`);
	if (partWay) return { version, ...partWay };
	return experiment.questions.length
		? {
				version,
				what: `Next: judging ${version}`,
				far: "Not judged on this rubric yet.",
			}
		: {
				version,
				what: "Next: the rubric",
				far: `${version} is judged once it is written.`,
			};
}

/** Begun and left with some of it to do: that comes next. */
function leftPartWay(
	stage: OverviewVersion["stage"],
	whose: string,
): GoingOn | undefined {
	const { at, done = 0, of = 0 } = stage ?? {};
	if (done >= of) return undefined;
	const count = `${done} of ${countOf(of, "replay")}`;
	return at === JUDGING
		? {
				what: "Judging stopped",
				far: `${count} judged`,
				row: `judging stopped: ${count} judged`,
			}
		: {
				what: `Next: ${whose} ${done ? `other ${countOf(of - done, "replay")}` : countOf(of, "replay")}`,
				far: `${done} of ${of} are in, nothing runs now.`,
				row: `${count} in, the others come next`,
			};
}
