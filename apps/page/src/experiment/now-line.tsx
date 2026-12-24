// What goes on in an experiment, in one line of its head whatever is open under it: its graph played while recording is
// on, its replays, its judges; at rest, the wave last judged, or, no version tried yet, the cases to replay. The clock ticks here, from the start the
// bench gives.
import type {
	OverviewExperiment,
	OverviewVersion,
} from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { clockWords, useNow } from "../lib/clock";
import { Live } from "../lib/pulse";
import { CopyForAgent } from "./agent-ask";
import {
	beforeFirstVersion,
	isBeforeFirstVersion,
	personsTurnIn,
	recordedWordsOf,
	recordingWordsOf,
} from "./before-first-version";
import { casesIn } from "./case-cover";
import { useAskFor } from "./more-cases";
import { waveDone } from "./wave-done";
import "./now-line.css";

export interface GoingOn {
	/** The version at work. */
	version?: string;
	what: string;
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
function casesRunOf({ original, stands, waves = [] }: OverviewVersion): string {
	const count = casesIn(stands ?? [], "in this wave");
	if (original || !stands || !count) return "";
	const areNew =
		waves.length > 1 && waves.at(-1)?.every(({ from }) => from === 0);
	return areNew
		? ` on ${SMALL[count] ?? count} more ${count === 1 ? "case" : "cases"}`
		: ` on ${count} of ${countOf(stands.length, "case")}`;
}

/** `Replaying v1 on 2 of 12 cases: 3 of 6 replays`, `Judging: 12 of 24 replays judged`: what the line at work does, as its
 * stage says it (runs-cases-waves#D35, #D39). */
function atWork({
	versions,
	stage,
	doing,
}: OverviewExperiment): GoingOn | undefined {
	const version = versions.findLast((each) => each.progress);
	if (!version || !stage || !doing) return undefined;
	const { at, done = 0, of = 0, times = [], start } = stage;
	const name = version.original || at === 1 ? "the original" : version.name;
	if (start && !start.endedAt)
		return {
			what: `Starting ${name}`,
			far: "",
			row: "starting",
			clock: { says: "for", since: start.startedAt },
		};
	const its = times.findLast((each) => each.at === at);
	const since = its?.lineStartedAt ?? its?.startedAt ?? doing.startedAt;
	const what =
		doing.doing === "judging"
			? "Judging"
			: at === 4
				? `Confirming ${name}`
				: `Replaying ${name}${casesRunOf(version)}`;
	// of several waves, how far the last is
	const count = (doing.doing !== "judging" && its?.waves?.at(-1)) || {
		done,
		of,
	};
	const unit =
		stage.unit ?? (doing.doing === "judging" ? "replays judged" : "replays");
	return {
		version: version.name,
		what: `${what}: ${count.done} of ${count.of} ${unit}`,
		row: `${doing.doing === "judging" ? "judging" : "replaying"}: ${count.done} of ${count.of} ${unit}`,
		far:
			doing.doing === "waiting on the rate limit"
				? "waiting on the rate limit"
				: "",
		...(since ? { clock: { says: "for", since } } : {}),
	};
}

function doneIn(experiment: OverviewExperiment): GoingOn | undefined {
	const done = waveDone(experiment);
	if (!done) return undefined;
	const { what, rest, sentence, version } = done;
	return {
		what,
		far: rest,
		...(sentence ? { ask: { sentence, version } } : {}),
	};
}

export function goingOnIn(
	experiment: OverviewExperiment,
	now: number,
): GoingOn | undefined {
	const { phase, recorded, cases, playing } = experiment;
	if (phase !== "running") return undefined;
	const work = atWork(experiment);
	if (work) return work;
	const fresh = recorded - cases;
	const isPlaying =
		playing && !(playing.until && Date.parse(playing.until) <= now);
	const isFirst = isBeforeFirstVersion(experiment);
	if (isPlaying)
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
	const turn = isFirst ? personsTurnIn(experiment) : undefined;
	if (turn || experiment.stage?.halt) return turn;
	return isFirst ? beforeFirstVersion(experiment) : doneIn(experiment);
}

export const YourTurn = () => <span className="turn">Your turn</span>;

interface NowLineProps {
	experiment: OverviewExperiment;
	/** A version that started while something was read, and the way to it (runs-cases-waves#D40). */
	offered?: string | undefined;
	onOffered?: () => void;
}

export const NowLine = (props: NowLineProps) =>
	goingOnIn(props.experiment, Date.now())?.clock ? (
		<Ticking {...props} />
	) : (
		<GoingOnWords {...props} now={Date.now()} />
	);

const Ticking = (props: NowLineProps) => (
	<GoingOnWords {...props} now={useNow(1000)} />
);

function GoingOnWords(props: NowLineProps & { now: number }) {
	const { offered } = props;
	const goingOn = goingOnIn(props.experiment, props.now);
	if (!goingOn && !offered) return null;
	const { what = "", far = "", clock, isYourTurn, ask } = goingOn ?? {};
	// the one offered is what goes on: said once, the way to it beside its count and its clock
	const isItsWork = offered !== undefined && goingOn?.version === offered;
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
			{offered && (
				<span className="now-started" data-testid="version-started">
					{!isItsWork && `${offered} has started `}
					<button type="button" className="xp-link" onClick={props.onOffered}>
						go to {offered}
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

/** `48 s`, `2:10`, `1 h 5 min`. */
function lastedWords(ms: number): string {
	const seconds = Math.max(1, Math.floor(ms / 1000));
	return seconds < HOUR
		? clockWords(seconds * 1000)
		: `${Math.floor(seconds / HOUR)} h ${Math.floor((seconds % HOUR) / 60)} min`;
}
