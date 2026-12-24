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
import "./now-line.css";

interface GoingOn {
	what: string;
	/** Beside it: how far. */
	far: string;
	/** What its clock counts, and from when, ISO; none at rest. */
	clock?: { says: "playing for" | "for"; since: string };
	isDone?: true;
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
		isDone: true,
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
	if (playing && !(playing.until && Date.parse(playing.until) <= now))
		return {
			...(recorded
				? {
						what: "Recording more cases",
						far: fresh ? `${fresh} new so far` : "none new yet",
					}
				: { what: "Recording cases", far: "none yet" }),
			clock: { says: "playing for", since: playing.since },
		};
	if (experiment.versions.some(({ original }) => !original))
		return experiment.stage?.halt ? undefined : roundDone(experiment);
	return fresh > 0
		? { what: countOf(fresh, "new case"), far: "not replayed yet" }
		: undefined;
}

export const NowLine = (props: { experiment: OverviewExperiment }) =>
	goingOnIn(props.experiment, Date.now())?.clock ? (
		<Ticking experiment={props.experiment} />
	) : (
		<GoingOnWords experiment={props.experiment} now={Date.now()} />
	);

const Ticking = (props: { experiment: OverviewExperiment }) => (
	<GoingOnWords experiment={props.experiment} now={useNow(1000)} />
);

function GoingOnWords(props: { experiment: OverviewExperiment; now: number }) {
	const goingOn = goingOnIn(props.experiment, props.now);
	if (!goingOn) return null;
	const { what, far, clock, isDone } = goingOn;
	return (
		<p
			className={
				clock ? "now-line" : isDone ? "now-line done" : "now-line rest"
			}
			data-component="NowLine"
			data-testid="now-line"
		>
			{clock && <Live />}
			<b>{what}</b>
			<span>
				{[
					far,
					clock &&
						`${clock.says} ${lastedWords(props.now - Date.parse(clock.since))}`,
				]
					.filter(Boolean)
					.join(" · ")}
			</span>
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
