// The list of a range: every run's divider and rows, oldest first, drawn only where they are in view. It opens at the
// newest, or at the run it is asked to stand at; what comes in, above or below, never moves what is being read, unless the
// end is in view, which stays in view. The strip over it is the clock of the run now at its top.
import type { RangeRun } from "@graph-bench/contracts";
import {
	type CSSProperties,
	type ReactNode,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { countOf } from "../lib/amount-words";
import {
	ClockHead,
	type ClockWindow,
	laneCountOf,
	RunStrip,
	type StripItem,
	stripHeightOf,
} from "../lib/clock";
import { laneOf, useOpenedRow } from "../lib/tool-page";
import { holderOf } from "./range-answer";
import { RunDivider, runKeyOf } from "./run-divider";
import {
	DIVIDER,
	layoutOf,
	ROW,
	type RunLayout,
	rowTopOf,
	runAt,
	slicesOf,
	withKept,
} from "./run-layout";
import type { RunsPlace } from "./runs-place";
import { dayWordsOf, midnightOf } from "./time-range";
import "./run-rows.css";

export interface ListedRun<Row> {
	run: RangeRun;
	/** What of it the filters leave, in order. */
	rows: Row[];
	/** How long its clock is, whatever the filters leave. */
	spanMs: number;
	/** Why it has no row, or what of it is not all recorded. */
	says?: { words: string; title?: string };
}

/** What a row is drawn with. */
export interface RowPlace {
	run: RangeRun;
	/** The stretch of the run's clock its bars are drawn on. */
	lane: ClockWindow;
}

/** Drawn over and under what is in view, so scrolling finds rows there; drawn again before half of it is gone. */
const BEYOND = 520;
/** The end counts as in view while the last row is. */
const NEAR_END = 28;
const SETTLED_MS = 140;

interface Drawn {
	top: number;
	bottom: number;
	/** The run at the list's top, by place. */
	first: number;
	atEnd: boolean;
}

export function RunRows<Row>(props: {
	runs: ListedRun<Row>[];
	place: RunsPlace;
	/** The scrolling box and its width: the caller sizes its columns by it. */
	scroller: { ref: RefObject<HTMLDivElement | null>; width: number };
	keyOf: (row: Row) => string;
	/** What is opened: a row's key, or a run's. */
	opened?: string;
	/** The row the address leads to when it names no opened one: a nested run's first. */
	standsAtRow?: string;
	/** Where a row stands on its run's clock. */
	timeOf: (row: Row) => ClockWindow | undefined;
	className: string;
	style?: CSSProperties;
	component: string;
	/** What the bars' fills mean. */
	legend?: ReactNode;
	head: (clock: ReactNode) => ReactNode;
	row: (row: Row, place: RowPlace) => ReactNode;
	strip: {
		itemsOf: (listed: ListedRun<Row>) => StripItem[];
		picked?: string;
		onPick: (id: string, listed: ListedRun<Row>) => void;
	};
	/** The filters leave nothing. */
	none?: ReactNode;
}) {
	const { runs, place, timeOf } = props;
	const { ref: scroller } = props.scroller;
	const hasEarlier = place.earlier !== undefined;
	const layout = useMemo(
		() =>
			layoutOf(
				runs.map(({ rows }) => rows.length),
				hasEarlier ? ROW : 0,
			),
		[runs, hasEarlier],
	);
	const [drawn, setDrawn] = useState<Drawn>(() =>
		firstGuess(layout, standsAt(runs, place) ?? runs.length - 1),
	);
	/** The row the keys are on: it stays drawn, so they go on from it. */
	const [focused, setFocused] = useState<string>();
	const latest = useRef({ runs, layout, place });
	latest.current = { runs, layout, place };
	const scrolled = useRef(new Set<() => void>());
	/** The newest run the person has had in view: those after it are new. */
	const [seenTo, setSeenTo] = useState(() => newestOf(runs));

	/** The arrival the list has gone to; one whose run is not read yet waits for it. */
	const arrived = useRef(place.seen.current?.arrival);

	/** Where the list is now, read from the box: what to draw, and what a change must not move. */
	const look = () => {
		const root = scroller.current;
		if (!root) return;
		const { runs, layout, place } = latest.current;
		const top = root.scrollTop;
		const height = root.clientHeight;
		const first = runAt(layout, top);
		const at = runs[first]?.run;
		const atEnd = top + height >= root.scrollHeight - NEAR_END;
		if (at)
			place.seen.current = {
				address: at.address,
				startedAt: at.startedAt,
				offset: top - (layout.tops[first] ?? 0),
				view: props.component,
				atEnd,
				arrival: arrived.current,
			};
		if (atEnd) setSeenTo(newestOf(runs));
		setDrawn((was) =>
			top - was.top >= Math.min(top, BEYOND / 2) &&
			was.bottom - (top + height) >= BEYOND / 2 &&
			was.first === first &&
			was.atEnd === atEnd
				? was
				: {
						top: Math.max(0, top - BEYOND),
						bottom: top + height + BEYOND,
						first,
						atEnd,
					},
		);
		for (const listener of scrolled.current) listener();
	};

	const looks = useRef(look);
	looks.current = look;

	const scrollTo = (top: number) => {
		if (scroller.current) scroller.current.scrollTop = top;
	};
	const toEnd = () => scrollTo(Number.MAX_SAFE_INTEGER);

	const wentNewest = useRef(place.toNewest);
	// before it is painted: what a change must not move is where it was
	// biome-ignore lint/correctness/useExhaustiveDependencies: at each change of what is listed, and each place asked for.
	useLayoutEffect(() => {
		const seen = place.seen.current;
		const stands = standsAt(runs, place);
		if (wentNewest.current !== place.toNewest) {
			wentNewest.current = place.toNewest;
			arrived.current = place.arrival;
			toEnd();
		} else if (arrived.current !== place.arrival && stands !== undefined) {
			arrived.current = place.arrival;
			const row = props.standsAtRow
				? (runs[stands]?.rows.findIndex(
						(each) => props.keyOf(each) === props.standsAtRow,
					) ?? 0)
				: 0;
			scrollTo((layout.tops[stands] ?? 0) + Math.max(0, row) * ROW);
		} else if (arrived.current !== place.arrival && place.at && hasEarlier)
			place.readEarlier?.();
		else {
			// a run named that is not listed yet is still waited for
			if (!place.at || stands !== undefined) arrived.current = place.arrival;
			if (!seen || seen.atEnd) toEnd();
			else {
				const same = runs.findIndex(({ run }) => run.address === seen.address);
				const next =
					same >= 0
						? same
						: runs.findIndex(({ run }) => run.startedAt >= seen.startedAt);
				if (next < 0) toEnd();
				else
					scrollTo(
						(layout.tops[next] ?? 0) +
							(same >= 0 && seen.view === props.component ? seen.offset : 0),
					);
			}
		}
		looks.current();
	}, [layout, place.arrival, place.toNewest]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: listens once; `looks` is always the latest.
	useLayoutEffect(() => {
		const root = scroller.current;
		if (!root) return;
		const onScroll = () => looks.current();
		const onFocus = ({ target }: FocusEvent) => {
			const row = (target as HTMLElement).closest<HTMLElement>(
				"[data-open-key]",
			);
			if (row?.dataset.openKey) setFocused(row.dataset.openKey);
		};
		root.addEventListener("scroll", onScroll, { passive: true });
		root.addEventListener("focusin", onFocus);
		const resized = new ResizeObserver(() => {
			const head = root.querySelector<HTMLElement>(".dt-head");
			root.style.setProperty("--run-head", `${head?.offsetHeight ?? 0}px`);
			if (latest.current.place.seen.current?.atEnd && !props.opened)
				root.scrollTop = root.scrollHeight;
			looks.current();
		});
		resized.observe(root);
		return () => {
			root.removeEventListener("scroll", onScroll);
			root.removeEventListener("focusin", onFocus);
			resized.disconnect();
		};
	}, []);
	useOpenedRow(scroller, props.opened);

	// near its top, the part before is asked for
	const isNearTop = drawn.top === 0 && !drawn.atEnd;
	// biome-ignore lint/correctness/useExhaustiveDependencies: asked again when the part read left more before it.
	useEffect(() => {
		if (isNearTop && hasEarlier) place.readEarlier?.();
	}, [isNearTop, place.earlier?.before]);

	const kept = useMemo(
		() =>
			placesOf(runs, props.keyOf, [
				...(props.opened ? [props.opened] : []),
				...(focused ? [focused] : []),
			]),
		[runs, props.keyOf, props.opened, focused],
	);
	const shown = useMemo(
		() => [
			...withKept(layout, slicesOf(layout, drawn.top, drawn.bottom), kept),
		],
		[layout, drawn.top, drawn.bottom, kept],
	);
	const lanes = useLanes({ runs, layout, scroller, scrolled, timeOf });
	const days = useMemo(
		() => (place.showsDays ? firstOfDays(runs) : undefined),
		[runs, place.showsDays],
	);
	const isStep = props.opened?.startsWith("run:") ?? false;
	const widest = useMemo(
		() => Math.max(0, ...runs.map(({ run }) => run.address.length)),
		[runs],
	);
	const first = runs[Math.min(drawn.first, runs.length - 1)];
	const newer = drawn.atEnd
		? 0
		: runs.filter(({ run }) => run.startedAt > seenTo).length;
	const lit =
		place.at &&
		holderOf(
			runs.map(({ run }) => run),
			place.at.graphId,
			place.at.run,
		)?.address;
	return (
		<>
			{first && (
				<TopStrip
					runs={runs}
					listed={first}
					layout={layout}
					scroller={scroller}
					scrolled={scrolled.current}
					timeOf={timeOf}
					strip={props.strip}
				/>
			)}
			{props.legend}
			<div
				className={`dt-pane list run-rows${place.showsDays ? " with-days" : ""} ${props.className}`}
				ref={scroller}
				style={
					{
						...props.style,
						"--run-name": `${Math.min(widest, 36) * 7.25 + 2}px`,
					} as CSSProperties
				}
				data-component={props.component}
			>
				{first && (
					<div className="dt-head">
						{props.head(
							<ClockHead lane={lanes.of(first)} whole={!lanes.isLong(first)} />,
						)}
					</div>
				)}
				{props.none}
				<div className="run-body" style={{ height: layout.height }}>
					{place.earlier && (
						<div className="run-earlier" data-testid="earlier-runs">
							reading {countOf(place.earlier.runs, "earlier run")}…
						</div>
					)}
					{shown.map(([at, rows]) => {
						const listed = runs[at] as ListedRun<Row>;
						const { run } = listed;
						const lane = lanes.of(listed);
						const key = runKeyOf(run.address);
						return (
							<section
								key={run.address}
								className="run-part"
								style={{
									top: layout.tops[at],
									height: DIVIDER + listed.rows.length * ROW,
								}}
							>
								<RunDivider
									run={run}
									day={
										days?.get(run.address) ??
										(days && at === drawn.first ? dayOf(run) : undefined)
									}
									isLit={run.address === lit}
									isOpen={props.opened === key}
									isStep={isStep}
									says={listed.says}
									thread={place.thread}
									onOpen={() =>
										place.onOpenRun(props.opened === key ? undefined : run)
									}
									onThread={place.onThread}
								/>
								{rows.map((index) => {
									const row = listed.rows[index] as Row;
									return (
										<div
											key={props.keyOf(row)}
											className="run-row"
											style={{ top: DIVIDER + index * ROW }}
										>
											{props.row(row, { run, lane })}
										</div>
									);
								})}
							</section>
						);
					})}
				</div>
			</div>
			{newer > 0 && (
				<button
					type="button"
					className="run-newer"
					data-testid="new-runs"
					data-component="new-runs"
					onClick={toEnd}
				>
					{countOf(newer, "new run")} ↓
				</button>
			)}
		</>
	);
}

/** Before the box is measured: a window's height of rows, so the first drawing is the right one. */
function firstGuess(layout: RunLayout, first: number): Drawn {
	const height = globalThis.innerHeight ?? 1000;
	const last = first === layout.tops.length - 1;
	const top = Math.max(
		0,
		last ? layout.height - height : (layout.tops[first] ?? 0),
	);
	return {
		top: Math.max(0, top - BEYOND),
		bottom: top + height + BEYOND,
		first: runAt(layout, top),
		atEnd: last,
	};
}

/** The run the address names, by place; none when it names none or the run is not listed. */
function standsAt<Row>(
	runs: ListedRun<Row>[],
	place: RunsPlace,
): number | undefined {
	if (!place.at) return undefined;
	const { graphId, run: name } = place.at;
	const held = holderOf(
		runs.map(({ run }) => run),
		graphId,
		name,
	);
	const at = runs.findIndex(({ run }) => run === held);
	return at < 0 ? undefined : at;
}

const newestOf = (runs: ListedRun<unknown>[]): string =>
	runs.at(-1)?.run.startedAt ?? "";

/** Where these keys are listed; a run's own is over its first row. */
function placesOf<Row>(
	runs: ListedRun<Row>[],
	keyOf: (row: Row) => string,
	keys: string[],
): { run: number; row: number }[] {
	if (keys.length === 0) return [];
	return runs.flatMap(({ run, rows }, at) =>
		keys.flatMap((key) => {
			if (key === runKeyOf(run.address)) return [{ run: at, row: -1 }];
			const row = rows.findIndex((each) => keyOf(each) === key);
			return row < 0 ? [] : [{ run: at, row }];
		}),
	);
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayOf = (run: RangeRun): string => {
	const at = new Date(run.startedAt);
	return `${WEEKDAYS[at.getDay()]} ${dayWordsOf(at, new Date())}`;
};

/** The first run of each day, and the day in words. */
function firstOfDays(runs: ListedRun<unknown>[]): Map<string, string> {
	const said = new Map<string, string>();
	let before = 0;
	for (const { run } of runs) {
		const midnight = midnightOf(new Date(run.startedAt)).getTime();
		if (midnight !== before) said.set(run.address, dayOf(run));
		before = midnight;
	}
	return said;
}

/** What a run's rows from one to another cover of its clock. */
function coveredBy<Row>(
	rows: Row[],
	timeOf: (row: Row) => ClockWindow | undefined,
	spanMs: number,
): ClockWindow {
	const times = rows.flatMap((row) => timeOf(row) ?? []);
	return times.length === 0
		? { fromMs: 0, toMs: spanMs }
		: {
				fromMs: Math.min(...times.map(({ fromMs }) => fromMs)),
				toMs: Math.max(...times.map(({ toMs }) => toMs)),
			};
}

/** A run's rows between the list's head and foot. */
function inViewOf<Row>(
	runs: ListedRun<Row>[],
	layout: RunLayout,
	root: HTMLElement | null,
	at: number,
): Row[] {
	if (!root) return [];
	const top = root.scrollTop + DIVIDER;
	const slice = slicesOf(
		layout,
		top,
		root.scrollTop + root.clientHeight - DIVIDER,
	).find(({ run }) => run === at);
	return slice ? (runs[at]?.rows.slice(slice.from, slice.to) ?? []) : [];
}

/**
 * The stretch of its clock each run is drawn on: the whole of it, but for a run longer than the list is high, whose
 * lane is a stretch around the rows in view, moved when scrolling stops.
 */
function useLanes<Row>(list: {
	runs: ListedRun<Row>[];
	layout: RunLayout;
	scroller: RefObject<HTMLDivElement | null>;
	scrolled: RefObject<Set<() => void>>;
	timeOf: (row: Row) => ClockWindow | undefined;
}) {
	const [height, setHeight] = useState(
		() => globalThis.innerHeight ?? Number.POSITIVE_INFINITY,
	);
	const [moved, setMoved] = useState<ReadonlyMap<string, ClockWindow>>(
		new Map(),
	);
	const latest = useRef(list);
	latest.current = list;
	const isLong = ({ rows }: ListedRun<Row>, within = height) =>
		rows.length * ROW > within;
	// biome-ignore lint/correctness/useExhaustiveDependencies: measured again when what is listed changes.
	useLayoutEffect(() => {
		const settle = () => {
			const { runs, layout, scroller, timeOf } = latest.current;
			const root = scroller.current;
			if (!root) return;
			setHeight(root.clientHeight);
			const next = slicesOf(
				layout,
				root.scrollTop,
				root.scrollTop + root.clientHeight,
			).flatMap(({ run: at }) => {
				const listed = runs[at];
				if (!listed || !isLong(listed, root.clientHeight)) return [];
				const inView = inViewOf(runs, layout, root, at);
				return [[listed, coveredBy(inView, timeOf, listed.spanMs)] as const];
			});
			setMoved((was) => {
				const lanes = next.map(([{ run, spanMs }, inView]) => {
					const whole = { fromMs: 0, toMs: spanMs };
					return [
						run.address,
						laneOf(inView, was.get(run.address) ?? whole, spanMs),
					] as const;
				});
				return lanes.length === was.size &&
					lanes.every(([address, lane]) => was.get(address) === lane)
					? was
					: new Map(lanes);
			});
		};
		let timer: ReturnType<typeof setTimeout>;
		const onScroll = () => {
			clearTimeout(timer);
			timer = setTimeout(settle, SETTLED_MS);
		};
		settle();
		const scrolled = latest.current.scrolled.current;
		scrolled.add(onScroll);
		return () => {
			clearTimeout(timer);
			scrolled.delete(onScroll);
		};
	}, [list.layout]);
	return {
		isLong: (listed: ListedRun<Row>) => isLong(listed),
		of: (listed: ListedRun<Row>): ClockWindow =>
			(isLong(listed) && moved.get(listed.run.address)) || {
				fromMs: 0,
				toMs: listed.spanMs,
			},
	};
}

/** The clock of the run at the list's top, as high for one run as for another: the list never moves under it. */
function TopStrip<Row>(props: {
	runs: ListedRun<Row>[];
	listed: ListedRun<Row>;
	layout: RunLayout;
	scroller: RefObject<HTMLDivElement | null>;
	scrolled: Set<() => void>;
	timeOf: (row: Row) => ClockWindow | undefined;
	strip: {
		itemsOf: (listed: ListedRun<Row>) => StripItem[];
		picked?: string;
		onPick: (id: string, listed: ListedRun<Row>) => void;
	};
}) {
	const { runs, listed, layout, scroller, scrolled, timeOf, strip } = props;
	const at = runs.indexOf(listed);
	const inViewNow = () =>
		coveredBy(
			inViewOf(runs, layout, scroller.current, at),
			timeOf,
			listed.spanMs,
		);
	const latest = useRef(inViewNow);
	latest.current = inViewNow;
	const [inView, setInView] = useState<ClockWindow>({
		fromMs: 0,
		toMs: listed.spanMs,
	});
	const [isDrawn, setDrawn] = useState(true);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another run at the top, or other rows, are measured at once.
	useLayoutEffect(() => {
		const measure = () => {
			const next = latest.current();
			setInView((was) =>
				was.fromMs === next.fromMs && was.toMs === next.toMs ? was : next,
			);
			const box = scroller.current?.closest<HTMLElement>(".splitbox");
			if (box) setDrawn(layout.height + 2 * ROW > box.clientHeight);
		};
		measure();
		scrolled.add(measure);
		return () => {
			scrolled.delete(measure);
		};
	}, [listed, layout, scrolled]);
	const height = useMemo(
		() =>
			stripHeightOf(
				Math.max(
					1,
					...runs.map(({ rows }) =>
						laneCountOf(rows.flatMap((row) => timeOf(row) ?? [])),
					),
				),
			),
		[runs, timeOf],
	);
	const items = useMemo(() => strip.itemsOf(listed), [strip.itemsOf, listed]);
	if (!isDrawn) return null;
	return (
		<div className="run-top-strip" style={{ minHeight: height }}>
			<RunStrip
				items={items}
				spanMs={listed.spanMs}
				shown={inView}
				picked={strip.picked}
				label={`${listed.run.address}: ${items.length} on its clock`}
				onPick={(id) => strip.onPick(id, listed)}
				onMoment={(ms) => {
					const row = listed.rows.findIndex(
						(each) => (timeOf(each)?.toMs ?? -1) >= ms,
					);
					scroller.current?.scrollTo({
						top: rowTopOf(layout, at, Math.max(0, row)) - DIVIDER,
					});
				}}
			/>
		</div>
	);
}
