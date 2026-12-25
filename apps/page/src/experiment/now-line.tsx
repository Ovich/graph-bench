// What goes on in an experiment, in one line of its head whatever is open under it: its graph played while recording is
// on, its replays, its judges; at rest, the wave last judged, or, no version tried yet, the cases to replay. The clock ticks here, from the start the
// bench gives.
import type {
	NowDoing,
	OverviewExperiment,
	OverviewVersion,
} from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { useNow } from "../lib/clock";
import { Live } from "../lib/pulse";
import { CopyForAgent } from "./agent-ask";
import {
	afterFirstResult,
	beforeFirstResult,
	endedWords,
	isBeforeFirstResult,
	isBeforeFirstVersion,
	isRecordingAt,
	personsTurnIn,
	recordedWordsOf,
	recordingWordsOf,
	stoppedByAgents,
} from "./before-first-version";
import { useAskFor } from "./more-cases";
import { leftForJudgeIn, workIn } from "./now-doing";
import { waveDone } from "./wave-done";
import "./now-line.css";

export interface GoingOn {
	/** The version it is about. */
	version?: string;
	what: string;
	/** The same where another version is open. */
	fromAnother?: string;
	/** Beside it: how far. */
	far: string;
	/** What its clock counts, and from when, ISO; none at rest. */
	clock?: { says: "playing for" | "for"; since: string };
	/** Nothing goes on until the person said something to their agent. */
	isYourTurn?: true;
	/** What the agent could be told, and of which version; without one, of the experiment. */
	ask?: { sentence: string; version?: string };
	/** Before a first version, the same in the original's row: decided once, so the two sides never differ (D43). */
	row?: string;
	/** Whose the turn is where it isn't the original's: the version to come. */
	turnOf?: string;
}

const SMALL = "no one two three four five six seven eight nine ten".split(" ");

/** ` on 2 of 12 cases`, then ` on six more cases`: those the line at work runs of the version. */
function casesRunOf(version: OverviewVersion): string {
	const { original, stands, inRound = [], waves = [] } = version;
	// the wave's own, those of it judged by now too
	const count = inRound.length;
	if (original || !stands || !count) return "";
	const areNew =
		waves.length > 1 && waves.at(-1)?.every(({ from }) => from === 0);
	return areNew
		? ` on ${SMALL[count] ?? count} more ${count === 1 ? "case" : "cases"}`
		: ` on ${count} of ${countOf(stands.length, "case")}`;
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
	const clock = { says: "for" as const, since };
	const version = experiment.versions.find(({ name }) => name === on);
	const its = version && { version: version.name };
	const name = version?.original ? "the original" : on;
	if (what === "getting ready")
		return {
			...its,
			what: name ? `Getting ${name} ready` : "Getting ready",
			far: "",
			row: what,
			clock,
		};
	if (what === "judging")
		return {
			...its,
			// before a version there is the original alone to judge
			what: `Judging${name && !isBeforeFirstVersion(experiment) ? ` ${name}` : ""}: ${replaysOf(now)}`,
			far: "",
			row: `judging: ${replaysOf(now)}`,
			clock,
		};
	if (what === "waiting for a judge")
		return {
			...its,
			what: `Waiting for a judge: ${judgedOf(now)}`,
			far: "",
			row: `${what}: ${judgedOf(now)}`,
			clock,
		};
	const { at, times = [] } = version?.stage ?? {};
	// of several waves, how far the last is
	const far = replaysOf(
		times.findLast((each) => each.at === at)?.waves?.at(-1) ?? now,
	);
	return {
		...its,
		what: `${at === 4 ? "Confirming" : "Replaying"} ${name}${version && at !== 4 ? casesRunOf(version) : ""}: ${far}`,
		...(version && !version.original && at !== 4
			? { fromAnother: `${name} has started: ${far}` }
			: {}),
		row: `replaying: ${far}`,
		far: what === "replaying" ? "" : what,
		clock,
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
	const { what, rest, sentence, version } = done;
	return {
		version,
		what,
		far: rest,
		...(sentence ? { ask: { sentence, version } } : {}),
	};
}

/** There is always something to say, so that the line never leaves (runs-cases-waves#D36). */
export function goingOnIn(
	experiment: OverviewExperiment,
	now: number,
): GoingOn {
	const { phase, recorded, cases, playing } = experiment;
	if (phase !== "running") return endedWords(experiment, waveDone(experiment));
	const work = atWork(experiment);
	if (work) return work;
	// said while runs are recorded too: nothing moves on until it is given
	const turn = personsTurnIn(experiment);
	if (turn) return turn;
	const fresh = recorded - cases;
	const isFirst = isBeforeFirstVersion(experiment);
	if (playing && isRecordingAt(experiment, now))
		return isFirst
			? {
					what: "Recording your app",
					far: recordedWordsOf(experiment),
					row: `recording: ${recordingWordsOf(experiment)}`,
					clock: { says: "for", since: playing.since },
				}
			: {
					what: "Recording more cases",
					far: fresh ? `${fresh} new so far` : "none new yet",
					clock: { says: "playing for", since: playing.since },
				};
	const left = leftForJudge(experiment);
	if (left) return left;
	if (isBeforeFirstResult(experiment)) return beforeFirstResult(experiment);
	return (
		stoppedByAgents(experiment) ??
		doneIn(experiment) ??
		afterFirstResult(experiment)
	);
}

export const YourTurn = () => <span className="turn">Your turn</span>;

interface NowLineProps {
	experiment: OverviewExperiment;
	/** A version that started while something was read, and the way to it (runs-cases-waves#D40). */
	offered?: string | undefined;
	/** The version open: the line speaking of another one ends in the way to that one. */
	shown?: string | undefined;
	onVersion?: (name: string) => void;
}

export const NowLine = (props: NowLineProps) =>
	goingOnIn(props.experiment, Date.now()).clock ? (
		<Ticking {...props} />
	) : (
		<GoingOnWords {...props} now={Date.now()} />
	);

const Ticking = (props: NowLineProps) => (
	<GoingOnWords {...props} now={useNow(1000)} />
);

function GoingOnWords(props: NowLineProps & { now: number }) {
	const { offered, shown } = props;
	const goingOn = goingOnIn(props.experiment, props.now);
	const { far, clock, isYourTurn, ask, version: spokenOf } = goingOn;
	const other = offered ?? (shown && spokenOf !== shown ? spokenOf : undefined);
	// said once, the way to it beside its count and its clock
	const isAboutOther = other !== undefined && other === spokenOf;
	const what = (isAboutOther && goingOn.fromAnother) || goingOn.what;
	return (
		<p
			className={`now-line${clock ? "" : isYourTurn ? " your-turn" : " rest"}`}
			data-component="NowLine"
			data-testid="now-line"
		>
			{isYourTurn && <YourTurn />}
			{clock && <Live />}
			<b>{what}</b>
			<span className="far">
				{[
					far,
					clock &&
						`${clock.says} ${lastedWords(props.now - Date.parse(clock.since))}`,
				]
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
		</p>
	);
}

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
