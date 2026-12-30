// What goes on in an experiment, in one line of its head whatever is open under it: its
// replays, its judges; at rest, the wave last judged, or, no version tried yet, the cases to run or to replay. The clock ticks here, from the start the
// bench gives.
import {
	keptBefore,
	type NowDoing,
	type OverviewExperiment,
	type OverviewVersion,
	replayCountText,
} from "@graph-bench/contracts";
import { countOf, smallWordOf } from "../lib/amount-words";
import { useNow } from "../lib/clock";
import { Live } from "../lib/pulse";
import { CopyForAgent } from "./agent-ask";
import {
	afterFirstResult,
	beforeFirstResult,
	endedWords,
	isBeforeFirstResult,
	isBeforeFirstVersion,
	isRehearsal,
	personsTurnIn,
	rehearsedOn,
	stoppedByAgents,
} from "./before-first-version";
import { standsOnRuns } from "./listed-cases";
import { useAskFor } from "./more-cases";
import { leftForJudgeIn, workIn } from "./now-doing";
import { type WaveFigure, waveDone } from "./wave-done";
import "./now-line.css";

export interface GoingOn {
	/** The version it is about. */
	version?: string;
	what: string;
	/** A result's: its figures, shown in place of `what`. */
	figures?: WaveFigure[];
	/** The same where another version is open. */
	fromAnother?: string;
	/** Beside it: how far. */
	far: string;
	/** From when its clock counts, ISO; none at rest. */
	since?: string;
	/** Nothing goes on until the person said something to their agent. */
	isYourTurn?: true;
	/** What the agent could be told, and of which version; without one, of the experiment. */
	ask?: { sentence: string; version?: string };
	/** Before a first version, the same in the original's row: decided once, so the two sides never differ (D43). */
	row?: string;
	/** Whose the turn is where it isn't the original's: the version to come. */
	turnOf?: string;
}

/** ` on 2 of 12 cases`, then ` on six more cases`: those the line at work runs of the version. */
function casesRunOf(
	version: OverviewVersion,
	{ everyCase }: OverviewExperiment,
): string {
	const { original, stands, inRound = [], waves = [] } = version;
	// the wave's own, those of it judged by now too
	const count = inRound.length;
	if (original || !stands || !count) return "";
	const areNew =
		waves.length > 1 && waves.at(-1)?.every(({ from }) => from === 0);
	return areNew
		? ` on ${smallWordOf(count)} more ${count === 1 ? "case" : "cases"}`
		: ` on ${count} of ${countOf(standsOnRuns(stands, everyCase).length, "case")}`;
}

/** `4 of 9 replays`. */
const replaysOf = ({ done = 0, of = 0 }: Pick<NowDoing, "done" | "of">) =>
	`${done} of ${countOf(of, "replay")}`;
const judgedOf = (now: NowDoing) => `${replaysOf(now)} judged`;

/** `Replaying v1 on 2 of 12 cases: 3 of 6 replays`, `Judging v1: 3 of 6 replays`: what the line at work or its judges do
 * (runs-cases-waves#D35, #D39). */
function atWork(experiment: OverviewExperiment): GoingOn | undefined {
	const now = workIn(experiment);
	if (!now) return undefined;
	const { what, on, since } = now;
	const version = experiment.versions.find(({ name }) => name === on);
	const its = version && { version: version.name };
	const name = version?.original ? "the original" : on;
	const isRehearsing = isRehearsal(experiment);
	if (what === "getting ready")
		return {
			...its,
			what: name ? `Getting ${name} ready` : "Getting ready",
			far: "",
			row: what,
			since,
		};
	if (what === "judging")
		return {
			...its,
			// before a version there is the original alone to judge
			what: isRehearsing
				? `Judging the original against itself: ${replaysOf(now)}`
				: `Judging${name && !isBeforeFirstVersion(experiment) ? ` ${name}` : ""}${version?.judgedAnew ? " on the new rubric" : ""}: ${replaysOf(now)}`,
			far: "",
			row: `judging: ${replaysOf(now)}`,
			since,
		};
	if (what === "waiting for a judge")
		return {
			...its,
			what: `Waiting for a judge: ${judgedOf(now)}`,
			far: "",
			row: `${what}: ${judgedOf(now)}`,
			since,
		};
	// a look at a commit on one case (`try --only`): no wave, nothing counted
	if (!version || now.of === undefined) {
		const its = name ? `Looking at ${name}` : "Replaying";
		return {
			what: `${its} on one case`,
			far: what === "replaying" ? "" : what,
			row: name ? `looking at ${name}` : what,
			since,
		};
	}
	const { at, times = [] } = version.stage ?? {};
	// of several waves, how far the last is
	const stage = times.findLast((each) => each.at === at);
	const far = stage?.waves
		? replayCountText(stage.done, stage.of, keptBefore(stage.waves))
		: replaysOf(now);
	return {
		...its,
		what: isRehearsing
			? `Replaying the original${rehearsedOn(experiment)}: ${far}`
			: `${at === 4 ? "Confirming" : "Replaying"} ${name}${version && at !== 4 ? casesRunOf(version, experiment) : ""}: ${far}`,
		...(version && !version.original && at !== 4
			? { fromAnother: `${name} has started: ${far}` }
			: {}),
		row: `replaying: ${far}`,
		far: what === "replaying" ? "" : what,
		since,
	};
}

/** Its line ended with replays no judge took: nothing goes on. */
function leftForJudge(experiment: OverviewExperiment): GoingOn | undefined {
	const left = leftForJudgeIn(experiment);
	return (
		left && {
			what: "Waiting for a judge",
			far: judgedOf(left),
			row: `waiting for a judge: ${judgedOf(left)}`,
		}
	);
}

function doneIn(experiment: OverviewExperiment): GoingOn | undefined {
	const done = waveDone(experiment);
	if (!done) return undefined;
	const { what, figures, rest, sentence, version } = done;
	return {
		version,
		what,
		figures,
		far: rest,
		...(sentence ? { ask: { sentence, version } } : {}),
	};
}

/** There is always something to say, so that the line never leaves (runs-cases-waves#D36). */
export function goingOnIn(experiment: OverviewExperiment): GoingOn {
	if (experiment.phase !== "running")
		return endedWords(experiment, waveDone(experiment));
	const work = atWork(experiment);
	if (work) return work;
	const turn = personsTurnIn(experiment);
	if (turn) return turn;
	const left = leftForJudge(experiment);
	if (left) return left;
	if (isBeforeFirstResult(experiment)) return beforeFirstResult(experiment);
	return (
		stoppedByAgents(experiment) ??
		doneIn(experiment) ??
		afterFirstResult(experiment)
	);
}

export const REHEARSAL =
	"Rehearsal: the original on a few cases first. Your agent has the cases, the criteria and the judging checked, and corrects them, before the rest runs";

/** The experiment itself is being tried, whatever goes on in it, until the original runs on the rest of its cases. */
const Rehearsal = () => (
	<span className="rehearsal" title={REHEARSAL}>
		Rehearsal
	</span>
);

export const YourTurn = () => <span className="turn">Your turn</span>;

interface NowLineProps {
	experiment: OverviewExperiment;
	/** A version that started while something was read, and the way to it (runs-cases-waves#D40). */
	offered?: string | undefined;
	/** The version open: the line speaking of another one ends in the way to that one. */
	shown?: string | undefined;
	onVersion?: (name: string) => void;
	/** The experiment that opened after this one, which ended, and the way to it. */
	next?: { n: number; onGo: () => void } | undefined;
}

export const NowLine = (props: NowLineProps) =>
	goingOnIn(props.experiment).since ? (
		<Ticking {...props} />
	) : (
		<GoingOnWords {...props} now={Date.now()} />
	);

const Ticking = (props: NowLineProps) => (
	<GoingOnWords {...props} now={useNow(1000)} />
);

function GoingOnWords(props: NowLineProps & { now: number }) {
	const { offered, shown, next } = props;
	const goingOn = goingOnIn(props.experiment);
	const { far, since, isYourTurn, ask, version: spokenOf } = goingOn;
	const isRehearsing = isRehearsal(props.experiment);
	const other = offered ?? (shown && spokenOf !== shown ? spokenOf : undefined);
	// said once, the way to it beside its count and its clock
	const isAboutOther = other !== undefined && other === spokenOf;
	const what = (isAboutOther && goingOn.fromAnother) || goingOn.what;
	return (
		<p
			className={`now-line${since ? "" : isYourTurn ? " your-turn" : " rest"}`}
			data-component="NowLine"
			data-testid="now-line"
		>
			{isYourTurn && <YourTurn />}
			{since && <Live amber={isRehearsing} />}
			{isRehearsing && <Rehearsal />}
			{goingOn.figures ? (
				<Figures ended={props.experiment.phase !== "running"}>
					{goingOn.figures}
				</Figures>
			) : (
				<b>{what}</b>
			)}
			<span className="far">
				{[far, since && `for ${lastedWords(props.now - Date.parse(since))}`]
					.filter(Boolean)
					.join(" · ")}
			</span>
			{ask && <Ask n={props.experiment.n} {...ask} />}
			{other && (
				<span className="now-started" data-testid="version-started">
					{offered && !isAboutOther && `${offered} has started `}
					<button
						type="button"
						className="xp-link"
						onClick={() => props.onVersion?.(other)}
					>
						go to {other}
					</button>
				</span>
			)}
			{next && (
				<span className="now-started" data-testid="experiment-opened">
					exp:{next.n} has opened{" "}
					<button type="button" className="xp-link" onClick={next.onGo}>
						go to exp:{next.n}
					</button>
				</span>
			)}
		</p>
	);
}

/** `v4 ▲ +61 16 cases   confirmation ~ +20 10 cases`. */
const Figures = (props: { ended: boolean; children: WaveFigure[] }) => (
	<>
		{props.ended && <b>Ended</b>}
		{props.children.map(({ of, mark, tone, score, on }) => (
			<span key={`${of} ${on}`} className="now-figure">
				<b>{of}</b>{" "}
				<span className={`xp-result ${tone}`}>
					{[mark, score].filter(Boolean).join(" ")}
				</span>{" "}
				{on}
			</span>
		))}
	</>
);

const Ask = (props: { n: number; sentence: string; version?: string }) => (
	<CopyForAgent sentence={useAskFor(props, props.version)(props.sentence)} />
);

const HOUR = 3600;

/** `0:22`, `2:10`, `1 h 5 min`. */
function lastedWords(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	const minutes = Math.floor((seconds % HOUR) / 60);
	return seconds < HOUR
		? `${minutes}:${String(seconds % 60).padStart(2, "0")}`
		: `${Math.floor(seconds / HOUR)} h ${minutes} min`;
}
