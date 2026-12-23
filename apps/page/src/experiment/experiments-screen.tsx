// The Experiments screen: read-only but for the labels; its places are read by experiment-places.ts. Every experiment at no
// place; one in its panels at `exp:<n>` and below; one drafted at `setup:<file>`; what one is made of at `exp:<n>/setup`; the Calibration screen, the one
// place the person writes (node-replay#D14), at `exp:<n>/calibration`.
import type { ExperimentsOverview, PoolGraph } from "@graph-bench/contracts";
import { useEffect, useRef } from "react";
import { countOf } from "../lib/amount-words";
import { ReadProblem } from "../lib/read-problem";
import { useRetriedRead } from "../lib/use-read-json";
import { calibrationAddressOf } from "./calibration-address";
import { CalibrationScreen } from "./calibration-screen";
import { CasePool } from "./case-pool";
import { DraftPage } from "./draft-page";
import { ExperimentPage } from "./experiment-page";
import {
	draftAddressOf,
	type ExperimentPlace,
	experimentAddressOf,
	experimentsPlaceOf,
	OVERVIEW_PATH,
} from "./experiment-places";
import { ExperimentSetupScreen } from "./experiment-setup";
import { GoneNotice, goneWhyOf } from "./gone-notice";
import { useExperimentsInstance } from "./instance-context";
import { ProjectList } from "./project-list";
import { openingPlaceOf } from "./version-list";
import "./experiment-page.css";
import { Loading } from "../lib/loading";

interface ScreenProps {
	/** The screen's address: `""`, an experiment's, its setup's, its labels'. */
	lab: string;
	liveSeq: number;
	onLab: (lab: string) => void;
}

export function ExperimentsScreen(props: ScreenProps) {
	const place = experimentsPlaceOf(props.lab);
	if (place.screen === "calibration")
		return (
			<CalibrationScreen
				place={place.calibration}
				liveSeq={props.liveSeq}
				onPlace={(calibration) =>
					props.onLab(
						calibration
							? calibrationAddressOf(calibration)
							: experimentAddressOf(place.calibration),
					)
				}
			/>
		);
	if (place.screen === "setup")
		return (
			<ExperimentSetupScreen
				experiment={place.experiment}
				rubric={place.rubric}
				liveSeq={props.liveSeq}
				onAddress={props.onLab}
			/>
		);
	return (
		<OverviewScreen
			{...props}
			{...(place.screen === "experiment" ? { place } : {})}
			{...(place.screen === "draft" ? { draft: place.file } : {})}
		/>
	);
}

/** The overview's answers counted: one more at each new value it is read as, none at a live seq alone. */
interface OverviewAnswer<Overview> {
	overview: Overview;
	at: number;
}

export const overviewAnswerOf = <Overview,>(
	counted: OverviewAnswer<Overview> | undefined,
	overview: Overview,
): OverviewAnswer<Overview> =>
	counted?.overview === overview
		? counted
		: { overview, at: (counted?.at ?? 0) + 1 };

/**
 * The overview, read for what is open: at each live seq while an experiment or a draft is, never while the list is, which
 * is read once as it opens and again at each return to it. What was read before stands meanwhile; `isFresh` once an
 * answer came since `open` last changed, so what is missing from it is truly gone.
 */
function useOverview(open: string | undefined, liveSeq: number) {
	const turn = useRef<{
		open: string | undefined;
		nth: number;
		before?: ExperimentsOverview;
	}>({ open, nth: 0 });
	const held = useRef<ExperimentsOverview>(undefined);
	const at = useRef("");
	const isTurned = turn.current.open !== open;
	if (isTurned)
		turn.current = { open, nth: turn.current.nth + 1, before: held.current };
	if (isTurned || open !== undefined || !held.current)
		at.current = `${turn.current.nth}:${liveSeq}`;
	const { reading, retry } = useRetriedRead<ExperimentsOverview>(
		OVERVIEW_PATH,
		at.current,
	);
	if (reading && "value" in reading) held.current = reading.value;
	const isFresh =
		reading !== undefined &&
		"value" in reading &&
		(reading.failed !== undefined || reading.value !== turn.current.before);
	return { reading, retry, isFresh };
}

/** Every experiment, or the one opened, started or a draft: all read from the one overview, so one opens at once. */
function OverviewScreen(
	props: ScreenProps & { place?: ExperimentPlace; draft?: string },
) {
	const { place, draft, onLab } = props;
	const instance = useExperimentsInstance();
	const open = place
		? experimentAddressOf({ experiment: place.experiment })
		: draft && draftAddressOf(draft);
	useKeyboardFollowsOpening(open);
	const { reading, retry, isFresh } = useOverview(open, props.liveSeq);
	/** The open experiment reads at the overview's answers, never beside them: after a purge the answer closes it
	 * before it asks for a comparison the purge removed (a 404 in the console, sv1 #39138). */
	const answered = useRef<OverviewAnswer<ExperimentsOverview>>(undefined);
	if (reading && "value" in reading)
		answered.current = overviewAnswerOf(answered.current, reading.value);
	const loading = (
		<Loading testId="overview-loading" what="reading the experiments…" />
	);
	if (!reading) return loading;
	if ("problem" in reading)
		return (
			<ReadProblem
				testId="overview-problem"
				what="The experiments"
				problem={reading.problem}
				onRetry={retry}
			/>
		);
	const { experiments, setups } = reading.value;
	if (draft) {
		const setup = setups?.find(({ file }) => file === draft);
		if (setup) return <DraftPage setup={setup} onList={() => onLab("")} />;
		return isFresh ? <ToList onLab={onLab} /> : loading;
	}
	if (!place) return <Experiments overview={reading.value} onLab={onLab} />;
	// a comparison says whose it is, whatever experiment its address names
	const experiment =
		experiments.find(({ comparisons }) =>
			comparisons.some(({ n }) => n === place.comparison),
		) ?? experiments.find(({ n }) => n === place.experiment);
	if (!experiment && !isFresh) return loading;
	return experiment ? (
		<ExperimentPage
			key={experiment.n}
			experiment={experiment}
			place={place}
			liveSeq={answered.current?.at ?? 0}
			onAddress={onLab}
		/>
	) : (
		<GoneNotice
			n={place.experiment}
			held={experiments.map(({ n }) => n)}
			instance={instance}
			onBack={() => onLab("")}
		/>
	);
}

/** A draft started or whose file is gone meanwhile: the list says what became of it. */
function ToList({ onLab }: Pick<ScreenProps, "onLab">) {
	const go = useRef(onLab);
	useEffect(() => go.current(""), []);
	return null;
}

/** The keyboard follows what opens: an experiment opened from its row by the keyboard has it on where one is, its
 * crumb; opened by its address, nothing takes it, no ring drawn unasked (D1-12); back on the list (Esc, the crumbs), it is
 * on that experiment's row again (V2-7, D1-4). */
function useKeyboardFollowsOpening(open: string | undefined) {
	/** What was open at the last render; `null` before the first. */
	const was = useRef<string | undefined | null>(null);
	/** Read as the next place renders, while the list it leaves still stands: whether a row of it had the keys. */
	const isFromRow = useRef(false);
	if (open !== was.current)
		isFromRow.current = !!document.activeElement?.closest(LINE);
	useEffect(() => {
		const before = was.current;
		was.current = open;
		if (before === null || before === open) return;
		if (open === undefined)
			document
				.querySelector<HTMLElement>(
					`${LINE}[data-line="${CSS.escape(before ?? "")}"]`,
				)
				?.focus();
		else if (before === undefined && isFromRow.current)
			document
				.querySelector<HTMLElement>(
					'[data-component="Crumbs"] [aria-current="page"]',
				)
				?.focus();
	});
}

/** A line of the list, its `data-line` the address of what it opens. */
const LINE = '[data-component="ExperimentLine"]';

/** Cases a draft can take: those recorded under the graph's dataVersion of today, never the stale (V2-17). */
const replayableOf = ({ kept, stale }: PoolGraph) => kept - stale;

/** No experiment yet: what to do next, naming the draft's command once cases are recorded. */
function NoExperiments(props: { pool?: readonly PoolGraph[] }) {
	const pool = props.pool ?? [];
	const most = [...pool].sort((a, b) => replayableOf(b) - replayableOf(a))[0];
	const staleMost = [...pool].sort((a, b) => b.stale - a.stale)[0];
	const dropped = useExperimentsInstance()?.experiments?.dropped;
	return (
		<div className="xp xp-empty" data-testid="overview-empty">
			<b>No experiments yet</b>
			{dropped && (
				<span data-testid="experiments-dropped">
					{goneWhyOf(0, [], { experiments: { count: 0, dropped } })}
				</span>
			)}
			<span className="xp-faint">
				Tell your agent what you want to see get better.
				{most && replayableOf(most) > 0
					? ` It drafts one from the ${countOf(replayableOf(most), "recorded case")} of ${most.graph}.`
					: staleMost?.stale
						? ` The ${countOf(staleMost.stale, "recorded case")} of ${staleMost.graph} ${staleMost.stale === 1 ? "is" : "are"} stale, from before the graph's data changed shape: run the graph again while recording to keep cases it can replay.`
						: props.pool &&
							" An experiment chooses its cases from the cases recorded below."}
			</span>
		</div>
	);
}

export function Experiments(props: {
	overview: ExperimentsOverview;
	onLab: (address: string) => void;
	now?: number;
}) {
	const { experiments, setups = [], pool } = props.overview;
	const list =
		experiments.length + setups.length === 0 ? (
			<NoExperiments pool={pool} />
		) : (
			<div
				className={pool ? "xp" : "xp xp-list"}
				data-testid="experiments-screen"
			>
				<ProjectList
					experiments={experiments}
					setups={setups}
					now={props.now}
					onExperiment={(each) =>
						props.onLab(experimentAddressOf(openingPlaceOf(each)))
					}
					onDraft={({ file }) => props.onLab(draftAddressOf(file))}
				/>
			</div>
		);
	// no pool in the records: the list alone, as before there was one
	if (!pool) return list;
	return (
		<div className="xp xp-overview" data-testid="experiments-overview">
			<section>
				<h2 className="xp-section">Experiments</h2>
				{list}
			</section>
			<CasePool pool={pool} now={props.now} />
		</div>
	);
}
