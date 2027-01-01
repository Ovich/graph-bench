// The Experiments screen: read-only but for the labels; its places are read by experiment-places.ts. Every experiment at no
// place; one in its panels at `exp:<n>` and below; the Calibration screen, the one
// place the person writes (node-replay#D14), at `exp:<n>/calibration`.
import type {
	ExperimentSetup,
	ExperimentsOverview,
} from "@graph-bench/contracts";
import { type RefObject, useEffect, useRef } from "react";
import { ReadProblem } from "../lib/read-problem";
import { useRetriedRead } from "../lib/use-read-json";
import { calibrationAddressOf } from "./calibration-address";
import { CalibrationScreen } from "./calibration-screen";
import {
	type ExperimentPlace,
	experimentAddressOf,
	experimentsPlaceOf,
	LISTED_PATH,
} from "./experiment-places";
import { GoneNotice, goneWhyOf } from "./gone-notice";
import { useExperimentsInstance } from "./instance-context";
import { NoExperimentPage } from "./no-experiment-page";
import { type ExperimentsRead, OpenedExperiment } from "./opened-experiment";
import { ProjectList } from "./project-list";
import { openingPlaceOf } from "./version-list";
import "./experiment-page.css";
import { Loading } from "../lib/loading";

interface ScreenProps {
	/** The screen's address: `""`, an experiment's, its labels'. */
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
	return (
		<OverviewScreen
			{...props}
			{...(place.screen === "experiment" ? { place } : {})}
		/>
	);
}

/**
 * The list, read at each live seq, one read at a time, and as something opens. What was read before stands meanwhile;
 * `isFresh` once an answer came since `open` last changed, so what is missing from it is truly gone.
 */
function useOverview(open: string | undefined, liveSeq: number) {
	const turn = useRef<{
		open: string | undefined;
		nth: number;
		before?: ExperimentsOverview;
	}>({ open, nth: 0 });
	const held = useRef<ExperimentsOverview>(undefined);
	if (turn.current.open !== open)
		turn.current = { open, nth: turn.current.nth + 1, before: held.current };
	const { reading, retry } = useRetriedRead<ExperimentsOverview>(
		LISTED_PATH,
		`${turn.current.nth}:${liveSeq}`,
	);
	if (reading && "value" in reading) held.current = reading.value;
	const isFresh =
		reading !== undefined &&
		"value" in reading &&
		(reading.failed !== undefined || reading.value !== turn.current.before);
	/** How many answers came, whatever each said. */
	const answers = useRef<{ last: typeof reading; count: number }>({
		last: undefined,
		count: 0,
	});
	if (reading !== answers.current.last)
		answers.current = { last: reading, count: answers.current.count + 1 };
	return { reading, retry, isFresh, answers: answers.current.count };
}

/** Every experiment, or the one opened: its head there at once from the list, or, the list not in yet, as soon as its own
 * answer is. */
function OverviewScreen(props: ScreenProps & { place?: ExperimentPlace }) {
	const { onLab } = props;
	const instance = useExperimentsInstance();
	const open =
		props.place && experimentAddressOf({ experiment: props.place.experiment });
	const isKeyboardDue = useKeyboardFollowsOpening(open);
	const { reading, retry, isFresh, answers } = useOverview(open, props.liveSeq);
	const first = useFirstOpened(
		open,
		reading && "value" in reading ? reading.value.experiments : undefined,
		onLab,
	);
	const place = props.place ?? first;
	const read = useRef<ExperimentsRead>(new Map());
	const loading = (
		<Loading testId="overview-loading" what="reading the experiments…" />
	);
	const unlisted =
		reading && "problem" in reading ? (
			<ReadProblem
				testId="overview-problem"
				what="The experiments"
				problem={reading.problem}
				onRetry={retry}
			/>
		) : (
			loading
		);
	const overview = reading && "value" in reading ? reading.value : undefined;
	if (!place)
		return overview ? (
			<Experiments overview={overview} onLab={onLab} />
		) : (
			unlisted
		);
	const experiments = overview?.experiments ?? [];
	// a comparison says whose it is, whatever experiment its address names
	const experiment =
		experiments.find(({ comparisons }) =>
			comparisons.some(({ n }) => n === place.comparison),
		) ?? experiments.find(({ n }) => n === place.experiment);
	const [newest] = experiments;
	const n = experiment?.n ?? place.experiment;
	return experiment || !isFresh ? (
		<OpenedExperiment
			key={n}
			n={n}
			listed={experiment}
			unlisted={unlisted}
			place={place}
			listAnswers={answers}
			read={read.current}
			newest={newest}
			isKeyboardDue={isKeyboardDue}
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

/** Left open with no experiment, the screen becomes the first one's as it starts: the same places, now filled, never a list of
 * one in between (runs-cases-waves#D36). */
function useFirstOpened(
	open: string | undefined,
	experiments: ExperimentsOverview["experiments"] | undefined,
	onLab: (lab: string) => void,
): ExperimentPlace | undefined {
	const wasNone = useRef(false);
	if (open !== undefined) wasNone.current = false;
	else if (experiments?.length === 0) wasNone.current = true;
	const [started] = experiments ?? [];
	const place =
		wasNone.current && started ? openingPlaceOf(started) : undefined;
	const address = place && experimentAddressOf(place);
	useEffect(() => {
		if (address !== undefined) onLab(address);
	}, [address, onLab]);
	return place;
}

/** The keyboard follows what opens: an experiment opened from its row by the keyboard has it on where one is, its
 * crumb; opened by its address, nothing takes it, no ring drawn unasked (D1-12); back on the list (Esc, the crumbs), it is
 * on that experiment's row again (V2-7, D1-4). */
function useKeyboardFollowsOpening(
	open: string | undefined,
): RefObject<boolean> {
	/** What was open at the last render; `null` before the first. */
	const was = useRef<string | undefined | null>(null);
	/** What opened is to have it once it is read: a row of the list had it, seen as the next place renders, while the list
	 * it leaves still stands. */
	const isDue = useRef(false);
	if (open !== was.current)
		isDue.current =
			was.current === undefined && !!document.activeElement?.closest(LINE);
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
	});
	return isDue;
}

/** A line of the list, its `data-line` the address of what it opens. */
const LINE = '[data-component="ExperimentLine"]';

/** None yet, or drafted alone: the screen of the first, and what an upgrade dropped. */
function NoExperiments(props: { draft: ExperimentSetup | undefined }) {
	const dropped = useExperimentsInstance()?.experiments?.dropped;
	return (
		<NoExperimentPage
			draft={props.draft}
			notice={
				dropped && (
					<p className="xp-faint" data-testid="experiments-dropped">
						{goneWhyOf(0, [], { experiments: { count: 0, dropped } })}
					</p>
				)
			}
		/>
	);
}

export function Experiments(props: {
	overview: ExperimentsOverview;
	onLab: (address: string) => void;
	now?: number;
}) {
	const { experiments, setups = [] } = props.overview;
	if (experiments.length === 0) return <NoExperiments draft={setups[0]} />;
	return (
		<div className="xp xp-list" data-testid="experiments-screen">
			<h1>Experiments</h1>
			<ProjectList
				experiments={experiments}
				setups={setups}
				now={props.now}
				onExperiment={(each) =>
					props.onLab(experimentAddressOf(openingPlaceOf(each)))
				}
			/>
		</div>
	);
}
