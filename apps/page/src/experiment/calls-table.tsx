// The calls an idea was tried on, as a table: one line each whatever the width, the figures under their names once. Where
// they do not all fit a column goes, never a second line. Fifty at a time, the rest counted; a call the human opened or
// is reading stays drawn, and stays where it is on the screen when others come above it.
import {
	type CSSProperties,
	Fragment,
	type ReactNode,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { useWidth } from "../lib/clock";
import { Explained } from "../lib/explained";
import { sideOf } from "../lib/side-by-side";
import { usePaneSteps } from "../lib/tool-page";
import { SAYS } from "./comparisons/says";
import { DayLine } from "./comparisons/tip-row";
import { sentCharsOf } from "./idea-parts";
import { type CallLane, lostOf, medianOf, tokensOutOf } from "./idea-rows";

/** A list of calls comes this many at a time. */
const CALLS_AT_ONCE = 50;
/** With this few, each is opened as the idea is. */
const CALLS_OPENED = 3;

/** What a line shows besides its name. */
export interface CallColumns {
	checks: string[];
	tokens: boolean;
	tries: boolean;
	/** Characters of the widest time sent; it explains the order, so it never goes. */
	sent: number;
	/** Its day stands over it. */
	timeOnly?: boolean;
}

/** One character of a figure, on average, and the space between two columns. */
const FIGURE_CHAR = 6.5;
const GAP = 14;
/** The name is read first: it keeps this much. */
const NAME_MIN = 128;
const CHECK_MIN = 44;

const widest = (texts: string[]) =>
	Math.ceil(Math.max(0, ...texts.map((text) => text.length)) * FIGURE_CHAR + 4);

/** The columns that fit for the calls drawn, and the grid they make. What can be read elsewhere goes first. */
export function columnsOf(
	lanes: CallLane[],
	checks: string[],
	width: number,
): { columns: CallColumns; template: string; nameWidth: number } {
	// a check none of the calls drawn has a mark for says nothing, line after line
	const graded = checks.filter((check) =>
		lanes.some((lane) => lane.counts.get(check)?.[1]),
	);
	const widthOf = new Map(
		graded.map((check) => [
			check,
			widest(
				lanes.map((lane) => {
					const count = lane.counts.get(check);
					return count?.[1] ? `${count[0]}/${count[1]}` : "";
				}),
			),
		]),
	);
	const hasTokens = lanes.some(
		(lane) => medianOf(tokensOutOf(lane.own)) !== undefined,
	);
	const columns: CallColumns = {
		checks: [...graded],
		tokens: hasTokens,
		tries: true,
		sent: sentCharsOf(lanes.map((lane) => ({ at: lane.at, rounds: lane.own }))),
	};
	const sizes = () => [
		// a check's own name heads it
		...columns.checks.map((check) =>
			Math.max(CHECK_MIN, widthOf.get(check) ?? 0),
		),
		...(columns.tokens ? [46] : []),
		...(columns.tries ? [54] : []),
		columns.sent * FIGURE_CHAR + 4,
	];
	const nameWidth = () =>
		width - sizes().reduce((sum, size) => sum + size + GAP, 0) - 14;
	const givesWay = [
		() => {
			columns.tries = false;
		},
		() => {
			columns.tokens = false;
		},
		...graded.slice(1).map(() => () => {
			columns.checks.pop();
		}),
	];
	for (const give of givesWay) {
		if (width === 0 || nameWidth() >= NAME_MIN) break;
		give();
	}
	return {
		columns,
		template: [
			"8px minmax(0, 1fr)",
			...sizes().map((size) => `${size}px`),
		].join(" "),
		nameWidth: Math.max(nameWidth(), 60),
	};
}

/** How many of the calls are drawn: the one read keeps as many under it, or the list would end and it would slide down. */
export const drawnTo = (count: number, readAt: number): number =>
	Math.max(count, readAt + 1 + CALLS_AT_ONCE);

export function CallsTable(props: {
	/** In the order shown: the newest round first. */
	lanes: CallLane[];
	checks: string[];
	/** Which lanes hold what was asked for first; absent, the newest is. They then come first, opened. */
	asked?: (lane: CallLane) => boolean;
	/** The call an address names: opened and in view, each time another is named. */
	named?: { variant: string };
	/** The one opened as a place: Back closes it, and opens the one before. */
	placed?: string;
	onPlace: (variant: string | undefined) => void;
	/** What passing a check is, as the human agreed it. */
	ruleOf?: (check: string) => string | undefined;
	children: (
		lane: CallLane,
		line: {
			open: boolean;
			onToggle: () => void;
			columns: CallColumns;
		},
	) => ReactNode;
}) {
	const { asked, named, ruleOf, placed } = props;
	const { ref, width } = useWidth<HTMLDivElement>();
	const [chosen, setChosen] = useState<Record<string, boolean>>({});
	const [placedWas, setPlacedWas] = useState(placed);
	if (placed !== placedWas) {
		setPlacedWas(placed);
		setChosen({
			...chosen,
			...(placedWas ? { [placedWas]: false } : {}),
			...(placed ? { [placed]: true } : {}),
		});
	}
	const [count, setCount] = useState(CALLS_AT_ONCE);
	// opened as the idea was; more calls coming never close them
	const [openedFirst] = useState(
		() =>
			new Set(
				props.lanes.length <= CALLS_OPENED
					? props.lanes.map((lane) => lane.variant)
					: [],
			),
	);
	const isOpen = (lane: CallLane) =>
		chosen[lane.variant] ?? (openedFirst.has(lane.variant) || !!asked?.(lane));
	// one that the first fifty would leave out comes first
	const [ahead, setAhead] = useState<string>();
	const [current, setCurrent] = useState<string>();
	/** Gone to by the pane's arrows: it comes under the heads. */
	const [gone, setGone] = useState<string>();
	const [met, setMet] = useState<{ variant: string }>();
	if (named && named !== met) {
		setMet(named);
		setCurrent(named.variant);
		setChosen({ ...chosen, [named.variant]: true });
		const at = props.lanes.findIndex((lane) => lane.variant === named.variant);
		setAhead(at >= CALLS_AT_ONCE ? named.variant : undefined);
	}
	useEffect(() => {
		if (named) bringToTop(ref.current, named.variant);
	}, [named, ref]);
	const isFirst = (lane: CallLane) =>
		Number(lane.variant === ahead) * 2 + Number(asked?.(lane) ?? false);
	const sorted =
		asked || ahead
			? [...props.lanes].sort((a, b) => isFirst(b) - isFirst(a))
			: props.lanes;
	const read = useSteady(ref, asked);
	// what stood above the call being read stays above it: holding it never asks to scroll above the top
	const before = useRef<string[]>([]);
	const lanes = keptAbove(sorted, before.current, read);
	before.current = lanes.map((lane) => lane.variant);
	const readAt = lanes.findIndex((lane) => lane.variant === read);
	const namedAt = lanes.findIndex((lane) => lane.variant === met?.variant);
	const drawn = drawnTo(
		count,
		Math.max(readAt, namedAt < CALLS_AT_ONCE ? namedAt : -1),
	);
	const shown = lanes.filter((lane, at) => at < drawn || chosen[lane.variant]);
	// a day stands over its calls only where they stand by time
	const isByTime = !asked && !ahead;
	// the one opened last, or the first that is
	const at = lanes.findIndex((lane) =>
		current === undefined ? isOpen(lane) : lane.variant === current,
	);
	usePaneSteps("case", at, lanes.length, (to) => {
		const next = lanes[to]?.variant;
		if (next === undefined) return;
		const left = lanes[at]?.variant;
		setChosen({
			...chosen,
			...(left ? { [left]: false } : {}),
			[next]: true,
		});
		setCurrent(next);
		setGone(next);
	});

	useEffect(() => {
		if (gone !== undefined) bringToTop(ref.current, gone);
	}, [gone, ref]);
	const { columns, template } = columnsOf(shown, props.checks, width);
	return (
		<div
			className="calltable"
			ref={ref}
			style={{ "--cs-cols": template } as CSSProperties}
			data-testid="idea-calls"
		>
			<div className="cs-cols">
				<span />
				<span>case</span>
				{columns.checks.map((check) => (
					<span key={check}>
						<Explained
							says={
								<>
									{ruleOf?.(check) && <p>Passes: {ruleOf(check)}.</p>}
									How many of its samples pass.
								</>
							}
						>
							{check}
						</Explained>
					</span>
				))}
				{columns.tokens && (
					<span>
						<Explained says={SAYS.tokens}>tokens</Explained>
					</span>
				)}
				{columns.tries && <span className="r">samples</span>}
				<span
					className="r"
					title={
						asked
							? "what was asked for first, then by when the newest round started"
							: "by when the newest round started, the newest first"
					}
				>
					sent{!asked && " ↓"}
				</span>
			</div>
			{shown.map((lane, index) => (
				<Fragment key={lane.variant}>
					{isByTime && <DayLine at={lane.at} above={shown[index - 1]?.at} />}
					{props.children(lane, {
						open: isOpen(lane),
						onToggle: () => {
							const opens = !isOpen(lane);
							setChosen((was) => ({ ...was, [lane.variant]: opens }));
							if (opens) props.onPlace(lane.variant);
							else if (lane.variant === placed) props.onPlace(undefined);
							setCurrent(lane.variant);
							setGone(undefined);
						},
						columns: { ...columns, timeOnly: isByTime },
					})}
				</Fragment>
			))}
			{lanes.length > shown.length && (
				<button
					type="button"
					className="cost-rest"
					onClick={() => setCount(shown.length + CALLS_AT_ONCE)}
				>
					{lanes.length - shown.length} more
				</button>
			)}
		</div>
	);
}

/** A call right under the heads that stay at the top of its pane. */
function bringToTop(table: HTMLElement | null, variant: string) {
	const row = table?.querySelector(`[data-variant="${CSS.escape(variant)}"]`);
	const heads = table?.querySelector(".cs-cols");
	const scroller = sideOf(table);
	if (!row || !heads || !scroller) return;
	scroller.scrollTop +=
		row.getBoundingClientRect().top -
		scroller.getBoundingClientRect().top -
		Number.parseFloat(getComputedStyle(heads).top) -
		heads.getBoundingClientRect().height;
}

/** In the new order, but each call that stood above `read` before is still above it. */
function keptAbove(
	lanes: CallLane[],
	before: string[],
	read: string | undefined,
): CallLane[] {
	const at = read === undefined ? -1 : before.indexOf(read);
	const held = lanes.find((lane) => lane.variant === read);
	if (at < 0 || !held) return lanes;
	const above = new Set(before.slice(0, at));
	const heldAt = lanes.indexOf(held);
	const first = lanes.filter(
		(lane, index) =>
			lane !== held && (above.has(lane.variant) || index < heldAt),
	);
	return [
		...first,
		held,
		...lanes.filter((lane) => lane !== held && !first.includes(lane)),
	];
}

/** A line that says it: its tries with no reply. */
export function LostOf(props: { lane: CallLane }) {
	const lost = lostOf(props.lane.own);
	return lost > 0 ? <span className="lost-said">{lost} failed</span> : null;
}

/**
 * Keeps the call being read where it is on the screen as calls come above it, or it moves among them: the browser's own
 * anchoring loses a node that is moved. At the very top with nothing opened nothing is held, so the newest shows as it
 * comes. `order` is the human's choice: when it changes, the list starts anew. Its variant, so it stays drawn.
 */
function useSteady(
	table: RefObject<HTMLElement | null>,
	order: unknown,
): string | undefined {
	const was = useRef(order);
	const held = useRef<{ row: HTMLElement; top: number }>(undefined);
	// read while rendering the change, before the rows move
	held.current =
		was.current === order || (!was.current && !order)
			? rowRead(table.current)
			: undefined;
	was.current = order;
	useLayoutEffect(() => {
		const { row, top } = held.current ?? {};
		if (!row?.isConnected || top === undefined) return;
		const moved = row.getBoundingClientRect().top - top;
		const scroller = sideOf(row);
		if (!scroller || Math.abs(moved) <= 0.5) return;
		// near the end there may be too little to scroll by: the table grows by what is missing
		const room =
			scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
		if (moved > room && table.current)
			table.current.style.paddingBottom = `${Number.parseFloat(table.current.style.paddingBottom || "0") + moved - room}px`;
		scroller.scrollTop += moved;
	});
	return held.current?.row.dataset.variant;
}

/** The call that is read: the first opened in view under the table's head, else the first; at the very top only an opened one. */
function rowRead(
	table: HTMLElement | null,
): { row: HTMLElement; top: number } | undefined {
	const scroller = sideOf(table);
	if (!table || !scroller) return undefined;
	const view = scroller.getBoundingClientRect();
	const edge =
		table.querySelector(".cs-cols")?.getBoundingClientRect().bottom ?? view.top;
	const inView = [...table.querySelectorAll<HTMLElement>(".callsec")].filter(
		(row) => {
			const { top, bottom } = row.getBoundingClientRect();
			return bottom > edge && top < view.bottom;
		},
	);
	const row =
		inView.find((each) => each.classList.contains("open")) ??
		(scroller.scrollTop > 0 ? inView[0] : undefined);
	return row && { row, top: row.getBoundingClientRect().top };
}
