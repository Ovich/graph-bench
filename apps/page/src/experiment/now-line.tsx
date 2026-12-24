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
	/** The version at work. */
	version?: string;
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
		version: version.name,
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
	const { what = "", far = "", clock, isDone } = goingOn ?? {};
	// the one offered is what goes on: said once, the way to it beside its count and its clock
	const isItsWork = offered !== undefined && goingOn?.version === offered;
	return (
		<p
			className={
				clock
					? "now-line"
					: isDone || !goingOn
						? "now-line done"
						: "now-line rest"
			}
			data-component="NowLine"
			data-testid="now-line"
		>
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

const HOUR = 3600;

/** `48 s`, `2:10`, `1 h 5 min`. */
function lastedWords(ms: number): string {
	const seconds = Math.max(1, Math.floor(ms / 1000));
	return seconds < HOUR
		? clockWords(seconds * 1000)
		: `${Math.floor(seconds / HOUR)} h ${Math.floor((seconds % HOUR) / 60)} min`;
}
