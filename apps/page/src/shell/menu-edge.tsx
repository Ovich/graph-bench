// The left menu's edge: dragged, or moved with ← and →; pressed twice, or Enter, it goes where the longest name fits.
import {
	type KeyboardEvent as KeyPressed,
	type PointerEvent as PointerMoved,
	useRef,
} from "react";
import { MENU_WIDTHS, widthByKey, widthIn } from "./menu-width";
import "./menu-edge.css";

export function MenuEdge(props: {
	width: number;
	onWidth: (width: number) => void;
}) {
	const { width, onWidth } = props;
	const edge = useRef<HTMLDivElement>(null);
	const frame = () => edge.current?.parentElement;
	// only the frame's style while it is dragged: React draws once, when it is let go
	const draw = (next: number) =>
		frame()?.style.setProperty("--rail", `${next}px`);
	const rest = (next: number) => {
		draw(next);
		onWidth(next);
	};
	const under = (event: PointerMoved) =>
		widthIn(event.clientX - (frame()?.getBoundingClientRect().left ?? 0));
	const fitNames = () => {
		const names = frame()?.querySelectorAll(".rail .gname") ?? [];
		rest(widthIn(width + Math.max(...[...names].map(missingWidthOf))));
	};
	return (
		// biome-ignore lint/a11y/useSemanticElements: a line the person moves, which no element is.
		<div
			ref={edge}
			className="menu-edge"
			data-component="MenuEdge"
			role="separator"
			tabIndex={0}
			aria-orientation="vertical"
			aria-label="width of the menu"
			aria-valuemin={MENU_WIDTHS.least}
			aria-valuemax={MENU_WIDTHS.most}
			aria-valuenow={width}
			title="drag, or ← →; twice, or Enter, for the longest name"
			onPointerDown={(event) =>
				event.currentTarget.setPointerCapture(event.pointerId)
			}
			onPointerMove={(event) => {
				if (event.currentTarget.hasPointerCapture(event.pointerId))
					draw(under(event));
			}}
			onPointerUp={(event) => rest(under(event))}
			onPointerCancel={() => draw(width)}
			onDoubleClick={fitNames}
			onKeyDown={(event: KeyPressed) => {
				const next = widthByKey(width, event.key);
				if (next === undefined && event.key !== "Enter") return;
				event.preventDefault();
				if (next === undefined) fitNames();
				else rest(next);
			}}
		/>
	);
}

/** What a graph's name lacks to stand on one line; under 0, what it has to spare. */
function missingWidthOf(name: Element): number {
	const measure = document.createElement("canvas").getContext("2d");
	if (!measure || !name.clientWidth) return Number.NEGATIVE_INFINITY;
	measure.font = getComputedStyle(name).font;
	// a pixel over: a width measured in parts of one is drawn whole
	return (
		measure.measureText(name.textContent ?? "").width + 1 - name.clientWidth
	);
}
