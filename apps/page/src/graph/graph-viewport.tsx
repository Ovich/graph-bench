// The graph pane's view of its drawing: zoomed in 25% steps (the corner's `+`/`−`, the keys `+`, `-`, `0` to fit,
// Ctrl/⌘+wheel around the cursor), panned by dragging the canvas, fitted when a graph or run opens unless a zoom was
// chosen for that graph this session, and a minimap in the bottom-right corner while the drawing overflows the pane.
import {
	type CSSProperties,
	type PointerEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { isPageKey, releaseFocusAfterPointer } from "../lib/page-key";
import type { GraphLayout } from "./graph-layout";
import {
	fitZoom,
	keepZoom,
	keptZoomOf,
	overflows,
	scrollAround,
	ZOOM_MAX,
	ZOOM_MIN,
	zoomIn,
	zoomOut,
	zoomWords,
} from "./graph-zoom";

/** The margin the drawing keeps around its layout, in graph units. */
export const DRAWING_MARGIN = 12;

interface PanelView {
	left: number;
	top: number;
	width: number;
	height: number;
}

export function GraphViewport(props: {
	graphId: string;
	/** Changes when another graph or run opens: the view fits again, or takes the zoom kept for the graph. */
	openKey: string;
	layout: GraphLayout | null;
	/** The node a hovered task row lights: the minimap marks it while it is out of view. */
	highlighted: string | null;
	/** The room to fit the drawing in. */
	roomOf: () => { width: number; height: number } | null;
	/** The drawing at `zoom`, or what the pane says instead of it. */
	children: (zoom: number) => ReactNode;
}) {
	const { graphId, openKey, layout } = props;
	const canvas = useRef<HTMLDivElement>(null);
	const [zoom, setZoom] = useState(1);
	const [panel, setPanel] = useState<PanelView>({
		left: 0,
		top: 0,
		width: 0,
		height: 0,
	});
	/** The scroll to set once the drawing is redrawn at the new zoom. */
	const pendingScroll = useRef<{ left: number; top: number } | null>(null);
	/** The opened graph or run waits for its layout to be fitted. */
	const fitPending = useRef(true);
	/** Fitted by the page, not zoomed by the person: fitted again when the room changes. */
	const fitted = useRef(true);
	const box = layout
		? {
				width: layout.width + DRAWING_MARGIN * 2,
				height: layout.height + DRAWING_MARGIN * 2,
			}
		: null;

	const readPanel = useCallback(() => {
		const element = canvas.current;
		if (!element) return;
		setPanel({
			left: element.scrollLeft,
			top: element.scrollTop,
			width: element.clientWidth,
			height: element.clientHeight,
		});
	}, []);

	/** Zooms to `to`, keeping the graph's point under `at` (a point in the pane; its centre when none) in place. */
	const zoomTo = useCallback(
		(to: number, at?: { x: number; y: number }, keep = true) => {
			const element = canvas.current;
			setZoom((from) => {
				if (element && from !== to) {
					const x = at?.x ?? element.clientWidth / 2;
					const y = at?.y ?? element.clientHeight / 2;
					pendingScroll.current = {
						left: scrollAround(element.scrollLeft, x, from, to),
						top: scrollAround(element.scrollTop, y, from, to),
					};
				}
				return to;
			});
			if (keep) {
				keepZoom(graphId, to);
				fitted.current = false;
			}
		},
		[graphId],
	);

	const fit = useCallback(() => {
		const element = canvas.current;
		if (!element || !box) return;
		const room = props.roomOf();
		pendingScroll.current = { left: 0, top: 0 };
		fitted.current = true;
		setZoom(
			fitZoom(box, {
				width: element.clientWidth,
				height: room?.height ?? element.clientHeight,
			}),
		);
	}, [box, props.roomOf]);
	const latestFit = useRef(fit);
	latestFit.current = fit;

	// biome-ignore lint/correctness/useExhaustiveDependencies: a new graph, run or layout asks for the fit again.
	useLayoutEffect(() => {
		fitPending.current = true;
	}, [openKey, layout]);
	useLayoutEffect(() => {
		if (!fitPending.current || !box || !canvas.current) return;
		fitPending.current = false;
		const kept = keptZoomOf(graphId);
		if (kept === undefined) fit();
		else {
			pendingScroll.current = { left: 0, top: 0 };
			fitted.current = false;
			setZoom(kept);
		}
	});
	useLayoutEffect(() => {
		const element = canvas.current;
		const scroll = pendingScroll.current;
		if (!element || !scroll) return;
		pendingScroll.current = null;
		element.scrollLeft = scroll.left;
		element.scrollTop = scroll.top;
		readPanel();
	});

	useEffect(() => {
		const element = canvas.current;
		if (!element) return;
		const observer = new ResizeObserver(readPanel);
		observer.observe(element);
		const tool = element.closest(".graph-body");
		const refit = new ResizeObserver(() => {
			if (fitted.current) latestFit.current();
		});
		if (tool) refit.observe(tool);
		return () => {
			observer.disconnect();
			refit.disconnect();
		};
	}, [readPanel]);

	// Ctrl/⌘+wheel zooms around the cursor; the listener is not passive, so the browser's own page zoom is held back.
	const zoomRef = useRef(zoom);
	zoomRef.current = zoom;
	useEffect(() => {
		const element = canvas.current;
		if (!element) return;
		const onWheel = (event: WheelEvent) => {
			if (!event.ctrlKey && !event.metaKey) return;
			event.preventDefault();
			const bounds = element.getBoundingClientRect();
			const from = zoomRef.current;
			const to = event.deltaY < 0 ? zoomIn(from) : zoomOut(from);
			zoomTo(to, {
				x: event.clientX - bounds.left,
				y: event.clientY - bounds.top,
			});
		};
		element.addEventListener("wheel", onWheel, { passive: false });
		return () => element.removeEventListener("wheel", onWheel);
	}, [zoomTo]);

	// `+` and `-` step, `0` fits: none of them is a tool's key (`1`–`5`), and a key typed into a field is never the page's.
	const keyActs = useRef<Record<string, () => void>>({});
	keyActs.current = {
		"+": () => zoomTo(zoomIn(zoom)),
		"=": () => zoomTo(zoomIn(zoom)),
		"-": () => zoomTo(zoomOut(zoom)),
		"0": fit,
	};
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (!isPageKey(event)) return;
			const act = keyActs.current[event.key];
			if (!act) return;
			event.preventDefault();
			act();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);

	// Dragging the canvas, never a node, pans it.
	const drag = useRef<{ x: number; y: number; left: number; top: number }>(
		null,
	);
	const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
		const element = canvas.current;
		if (!element || event.button !== 0) return;
		if ((event.target as Element).closest("[data-node], button, a")) return;
		drag.current = {
			x: event.clientX,
			y: event.clientY,
			left: element.scrollLeft,
			top: element.scrollTop,
		};
		element.setPointerCapture(event.pointerId);
		element.classList.add("panning");
	};
	const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
		const element = canvas.current;
		const start = drag.current;
		if (!element || !start) return;
		element.scrollLeft = start.left - (event.clientX - start.x);
		element.scrollTop = start.top - (event.clientY - start.y);
	};
	const endDrag = (event: PointerEvent<HTMLDivElement>) => {
		if (!drag.current) return;
		drag.current = null;
		canvas.current?.releasePointerCapture(event.pointerId);
		canvas.current?.classList.remove("panning");
	};

	const drawn = box
		? { width: box.width * zoom, height: box.height * zoom }
		: null;
	return (
		<div
			className="graph-view"
			style={
				drawn
					? ({ "--drawn": `${Math.ceil(drawn.height) + 2}px` } as CSSProperties)
					: undefined
			}
		>
			<div
				ref={canvas}
				className="graph-canvas"
				data-testid="graph-canvas"
				data-component="graph-canvas"
				onScroll={readPanel}
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onPointerUp={endDrag}
				onPointerCancel={endDrag}
			>
				{props.children(zoom)}
			</div>
			{layout && (
				<div
					className="zoom"
					data-testid="graph-zoom"
					data-component="zoom-controls"
				>
					<button
						type="button"
						title="zoom out (-)"
						aria-label="zoom out"
						data-testid="zoom-out"
						disabled={zoom <= ZOOM_MIN}
						onClick={(event) => {
							releaseFocusAfterPointer(event);
							zoomTo(zoomOut(zoom));
						}}
					>
						−
					</button>
					<button
						type="button"
						className="zoom-level"
						title="fit the graph (0)"
						data-testid="zoom-level"
						onClick={(event) => {
							releaseFocusAfterPointer(event);
							fit();
						}}
					>
						{zoomWords(zoom)}
					</button>
					<button
						type="button"
						title="zoom in (+)"
						aria-label="zoom in"
						data-testid="zoom-in"
						disabled={zoom >= ZOOM_MAX}
						onClick={(event) => {
							releaseFocusAfterPointer(event);
							zoomTo(zoomIn(zoom));
						}}
					>
						+
					</button>
				</div>
			)}
			{layout && box && drawn && overflows(drawn, panel) && (
				<Minimap
					layout={layout}
					box={box}
					zoom={zoom}
					panel={panel}
					highlighted={props.highlighted}
					onMove={(left, top) => {
						const element = canvas.current;
						if (!element) return;
						element.scrollLeft = left;
						element.scrollTop = top;
					}}
				/>
			)}
		</div>
	);
}

const MINIMAP_WIDTH = 180;
const MINIMAP_HEIGHT = 120;

/** The whole graph in miniature with the pane's view as a rectangle; a click or a drag in it moves the view there. */
function Minimap(props: {
	layout: GraphLayout;
	box: { width: number; height: number };
	zoom: number;
	panel: PanelView;
	highlighted: string | null;
	onMove: (left: number, top: number) => void;
}) {
	const { layout, box, zoom, panel } = props;
	const lit = layout.nodes.find((node) => node.id === props.highlighted);
	const litOutOfView = lit && !inView(lit, zoom, panel);
	const scale = Math.min(
		MINIMAP_WIDTH / box.width,
		MINIMAP_HEIGHT / box.height,
	);
	const dragging = useRef(false);
	const moveTo = (event: PointerEvent<SVGSVGElement>) => {
		const bounds = event.currentTarget.getBoundingClientRect();
		const x = (event.clientX - bounds.left) / scale;
		const y = (event.clientY - bounds.top) / scale;
		props.onMove(x * zoom - panel.width / 2, y * zoom - panel.height / 2);
	};
	return (
		<svg
			className="minimap"
			data-testid="graph-minimap"
			data-component="minimap"
			width={box.width * scale}
			height={box.height * scale}
			viewBox={`${-DRAWING_MARGIN} ${-DRAWING_MARGIN} ${box.width} ${box.height}`}
			role="img"
			aria-label="the whole graph, the view outlined"
			onPointerDown={(event) => {
				dragging.current = true;
				event.currentTarget.setPointerCapture(event.pointerId);
				moveTo(event);
			}}
			onPointerMove={(event) => {
				if (dragging.current) moveTo(event);
			}}
			onPointerUp={(event) => {
				dragging.current = false;
				event.currentTarget.releasePointerCapture(event.pointerId);
			}}
		>
			{layout.nodes.map((node) => (
				<rect
					key={node.id}
					className={node.isSubgraph ? "mini-group" : "mini-node"}
					x={node.x}
					y={node.y}
					width={node.width}
					height={node.height}
				/>
			))}
			{lit && litOutOfView && (
				<rect
					className="mini-mark"
					data-testid="minimap-mark"
					x={lit.x}
					y={lit.y}
					width={lit.width}
					height={lit.height}
				/>
			)}
			<rect
				className="mini-view"
				data-testid="minimap-view"
				x={panel.left / zoom - DRAWING_MARGIN}
				y={panel.top / zoom - DRAWING_MARGIN}
				width={Math.min(panel.width / zoom, box.width)}
				height={Math.min(panel.height / zoom, box.height)}
			/>
		</svg>
	);
}

/** A node wholly inside the pane's view at `zoom`. */
function inView(
	node: { x: number; y: number; width: number; height: number },
	zoom: number,
	panel: PanelView,
): boolean {
	const left = (node.x + DRAWING_MARGIN) * zoom;
	const top = (node.y + DRAWING_MARGIN) * zoom;
	return (
		left >= panel.left &&
		top >= panel.top &&
		left + node.width * zoom <= panel.left + panel.width &&
		top + node.height * zoom <= panel.top + panel.height
	);
}
