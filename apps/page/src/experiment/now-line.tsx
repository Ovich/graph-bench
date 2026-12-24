// What goes on in an experiment, in one line of its head whatever is open under it: its graph played while recording is
// on, its replays, its judges; at rest, the round last judged, or, no version tried yet, the cases to replay. The clock ticks here, from the start the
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
} from "./before-first-version";
import { experimentAddressOf } from "./experiment-places";
import { useExperimentsInstance } from "./instance-context";
import "./now-line.css";

export interface GoingOn {
	what: string;
	/** Beside it: how far. */
	far: string;
	/** What its clock counts, and from when, ISO; none at rest. */
	clock?: { says: "playing for" | "for"; since: string };
	/** Nothing goes on until the person said something to their agent. */
	isYourTurn?: true;
	/** What to say to the agent, copied. */
	ask?: string;
}

/** `Replaying the original: 4 of 9`, `Judging: 12 of 40`: what the line at work does, as its stage says it. */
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
			clock: { says: "for", since: start.startedAt },
		};
	const its = times.findLast((each) => each.at === at);
	const since = its?.lineStartedAt ?? its?.startedAt ?? doing.startedAt;
	const what =
		doing.doing === "judging"
			? "Judging"
			: at === 4
				? `Confirming ${name}`
				: `Replaying ${name}`;
	return {
		what: `${what}: ${done} of ${of}`,
		far:
			doing.doing === "waiting on the rate limit"
				? "waiting on the rate limit"
				: "",
		...(since ? { clock: { says: "for", since } } : {}),
	};
}

/** `Done: v3 on 8 of 16 cases`: the version judged last, and on how many of the experiment's cases. */
function roundDone({
	versions,
	comparisons,
	recorded,
}: OverviewExperiment): GoingOn | undefined {
	const judgedAt = ({ result }: OverviewVersion) =>
		comparisons.find(({ n }) => n === result)?.judgedAt ?? "";
	const [last] = versions
		.filter(
			(each) => !each.original && !each.earlierQuestions && judgedAt(each),
		)
		.sort((one, other) => judgedAt(other).localeCompare(judgedAt(one)));
	if (!last) return undefined;
	const { judged, of } = last.partly ?? { judged: recorded, of: recorded };
	if (!judged) return undefined;
	return {
		what: `Done: ${last.name} on ${judged} of ${countOf(of, "case")}`,
		far: "",
	};
}

export function goingOnIn(
	experiment: OverviewExperiment,
	now: number,
	address = "",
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
					clock: { says: "for", since: playing.since },
				}
			: {
					what: "Recording more cases",
					far: fresh ? `${fresh} new so far` : "none new yet",
					clock: { says: "playing for", since: playing.since },
				};
	const turn = isFirst ? personsTurnIn(experiment, address) : undefined;
	if (turn || experiment.stage?.halt) return turn;
	return isFirst ? beforeFirstVersion(experiment) : roundDone(experiment);
}

export function NowLine(props: { experiment: OverviewExperiment }) {
	const { experiment } = props;
	const project = useExperimentsInstance()?.project.name;
	const said = {
		experiment,
		address: `gbench://${project}/${experimentAddressOf({ experiment: experiment.n })}`,
	};
	return goingOnIn(experiment, Date.now())?.clock ? (
		<Ticking {...said} />
	) : (
		<GoingOnWords {...said} now={Date.now()} />
	);
}

interface Said {
	experiment: OverviewExperiment;
	/** What the agent is told it by. */
	address: string;
}

const Ticking = (props: Said) => <GoingOnWords {...props} now={useNow(1000)} />;

function GoingOnWords(props: Said & { now: number }) {
	const goingOn = goingOnIn(props.experiment, props.now, props.address);
	if (!goingOn) return null;
	const { what, far, clock, isYourTurn, ask } = goingOn;
	return (
		<p
			className={`now-line${clock ? "" : isYourTurn ? " your-turn" : " rest"}`}
			data-component="NowLine"
			data-testid="now-line"
		>
			{isYourTurn && <span className="turn">Your turn</span>}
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
			{ask && <CopyForAgent sentence={ask} />}
		</p>
	);
}

const HOUR = 3600;

/** `48 s`, `2:10`, `1 h 5 min`. */
function lastedWords(ms: number): string {
	const seconds = Math.max(1, Math.floor(ms / 1000));
	return seconds < HOUR
		? clockWords(seconds * 1000)
		: `${Math.floor(seconds / HOUR)} h ${Math.floor((seconds % HOUR) / 60)} min`;
}
