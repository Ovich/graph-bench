// The whole run in one strip: every call where it ran, calls that overlapped one above the other, and a frame on the
// stretch the rows below show. Drawn only when the rows do not all fit: otherwise the rows are the picture.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { type ClockWindow, clockWords, spanWords, ticksOf } from "./window";
import "./clock.css";

export interface StripItem {
	id: string;
	fromMs: number;
	toMs: number;
	/** Parts of the item in order, each a share of its time and the fill it wears. */
	parts: { share: number; fill: string; edge?: boolean }[];
	title: string;
	tone?: "err" | "thin";
}

const LANE = 9;
const LANES_MAX = 9;

/** Each item's lane: the first one free at its start. */
function lanesOf(items: ClockWindow[]): number[] {
	const ends: number[] = [];
	return items.map((item) => {
		let lane = ends.findIndex((end) => end <= item.fromMs + 1);
		if (lane < 0) lane = ends.length < LANES_MAX ? ends.length : LANES_MAX - 1;
		ends[lane] = Math.max(ends[lane] ?? 0, item.toMs);
		return lane;
	});
}

/** How many lanes the strip draws these on. */
export const laneCountOf = (items: ClockWindow[]): number =>
	Math.max(1, ...lanesOf(items).map((lane) => lane + 1));

/** How high a strip of so many lanes stands, the room around it included. */
export const stripHeightOf = (laneCount: number): number =>
	laneCount * LANE + 24 + 14;

export function useWidth<E extends HTMLElement>() {
	const ref = useRef<E>(null);
	const [width, setWidth] = useState(0);
	useLayoutEffect(() => {
		const element = ref.current;
		if (!element) return;
		const measure = () => setWidth(element.clientWidth);
		measure();
		const resized = new ResizeObserver(measure);
		resized.observe(element);
		return () => resized.disconnect();
	}, []);
	return { ref, width };
}

export function RunStrip(props: {
	items: StripItem[];
	spanMs: number;
	shown: ClockWindow;
	picked?: string;
	label: string;
	onPick: (id: string) => void;
	/** Brings the rows sent at this moment into view. */
	onMoment: (ms: number) => void;
}) {
	const { ref, width } = useWidth<HTMLDivElement>();
	const { items, spanMs, shown } = props;
	const lanes = useMemo(() => lanesOf(items), [items]);
	const laneCount = Math.max(1, ...lanes.map((lane) => lane + 1));
	const height = laneCount * LANE;
	const x = (ms: number) => (ms / spanMs) * width;
	const drag = (event: React.PointerEvent<SVGSVGElement>) => {
		const box = event.currentTarget.getBoundingClientRect();
		props.onMoment(((event.clientX - box.left) / box.width) * spanMs);
	};
	return (
		<div
			className="runstrip"
			ref={ref}
			data-component="run-strip"
			data-testid="run-strip"
		>
			{width > 0 && (
				<svg
					width={width}
					height={height + 24}
					role="img"
					aria-label={props.label}
					onPointerDown={(event) => {
						const id = (event.target as Element).closest<SVGGElement>(
							"[data-id]",
						)?.dataset.id;
						if (id) return props.onPick(id);
						event.preventDefault();
						event.currentTarget.setPointerCapture(event.pointerId);
						drag(event);
					}}
					onPointerMove={(event) => {
						if (event.buttons === 1) drag(event);
					}}
				>
					{ticksOf(0, spanMs, width > 700 ? 12 : 7)
						.filter((at) => x(at) < width - 30)
						.map((at) => (
							<g key={at}>
								<line
									className="grid"
									x1={x(at)}
									x2={x(at)}
									y1={4}
									y2={height + 8}
								/>
								<text
									x={x(at) + (at === 0 ? 0 : 4)}
									y={height + 20}
									className="tick"
								>
									{at === 0 ? "0" : clockWords(at)}
								</text>
							</g>
						))}
					<rect
						className="inview"
						x={x(shown.fromMs)}
						y={1}
						width={Math.max(4, x(shown.toMs) - x(shown.fromMs))}
						height={height + 8}
						rx={3}
					/>
					{items.map((item, index) => {
						const left = x(item.fromMs);
						const wide = Math.max(2, x(item.toMs) - left - 0.6);
						const top = 5 + (lanes[index] ?? 0) * LANE;
						const thin = item.tone === "thin";
						let at = left;
						return (
							<g
								key={item.id}
								data-id={item.id}
								className={item.id === props.picked ? "item on" : "item"}
							>
								<title>{item.title}</title>
								{item.parts.map((part, order) => {
									const from = at;
									at += wide * part.share;
									return (
										<rect
											// biome-ignore lint/suspicious/noArrayIndexKey: an item's parts are its order
											key={order}
											x={from}
											y={thin ? top + 2 : top}
											width={Math.max(0.4, wide * part.share)}
											height={thin ? LANE - 6 : LANE - 2}
											fill={part.fill}
											{...(part.edge && {
												stroke: "var(--plain-edge)",
												strokeWidth: 0.8,
											})}
										/>
									);
								})}
								{item.id === props.picked && (
									<rect
										className="ring"
										x={left - 2}
										y={top - 2}
										width={wide + 4}
										height={LANE + 2}
										rx={2}
									/>
								)}
							</g>
						);
					})}
				</svg>
			)}
		</div>
	);
}

/** The marks a lane names, and so the only ones it draws: the last part of the head is its span's. */
const namedTicks = ({ fromMs, toMs }: ClockWindow, wide = false) =>
	ticksOf(fromMs, toMs, wide ? 6 : 3).filter(
		(at) => (at - fromMs) / (toMs - fromMs || 1) < (wide ? 0.62 : 0.36),
	);

/** The lane's head: its marks, and how long a stretch it draws. */
export function ClockHead(props: {
	lane: ClockWindow;
	whole: boolean;
	/** A lane with room for more marks. */
	wide?: boolean;
}) {
	const { fromMs, toMs } = props.lane;
	const span = toMs - fromMs || 1;
	return (
		<span
			className="clock-axis"
			title={
				props.whole
					? `the run's clock, whole: ${spanWords(span)}`
					: `${spanWords(span)} of the run's clock, around the rows in view; it moves when scrolling stops`
			}
		>
			{namedTicks(props.lane, props.wide).map((at) => (
				<i key={at} style={{ left: `${((at - fromMs) / span) * 100}%` }}>
					{at === 0 ? "0" : clockWords(at)}
				</i>
			))}
			<em>
				{spanWords(span)} {props.whole ? "run" : "shown"}
			</em>
		</span>
	);
}

/** The same marks as hairlines behind a lane's bars. */
export function ClockGrid(props: { lane: ClockWindow; wide?: boolean }) {
	const { fromMs, toMs } = props.lane;
	const span = toMs - fromMs || 1;
	return namedTicks(props.lane, props.wide).map((at) => (
		<i
			key={at}
			className="clock-grid"
			style={{ left: `${((at - fromMs) / span) * 100}%` }}
		/>
	));
}
