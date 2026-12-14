// A list or a canvas and, beside it, the one thing opened from it: the first keeps its place and its size of type, the
// side scrolls on its own. The side has three widths: 44 %, 60 %, and all of it; the line between the two is dragged, or
// moved with ← and →, and rests at the nearest. Beside the first when there is room, under it (as a browser's own tools
// dock) when there is not, with no line to move. Callers know none of the widths, the dragging or what is remembered.
import {
	type CSSProperties,
	type KeyboardEvent as KeyPressed,
	type PointerEvent as PointerMoved,
	type ReactNode,
	useEffect,
	useLayoutEffect,
	useRef,
} from "react";
import { isTextField } from "../text-field";
import { type Share, stepFrom, stepNearest, useShare } from "./share";
import "./side-by-side.css";

export function SideBySide(props: {
	/** Its width is remembered by this name. */
	name: string;
	children: ReactNode;
	/** What is opened; none, the first has the whole width. */
	side?: ReactNode;
	/** Changes with what is opened: the side then starts at its top. */
	sideKey?: string;
	label: string;
	/** The side's width until the person chooses one. */
	start?: Share;
	/** Under the first, the side is short: the first keeps the larger part. */
	short?: boolean;
	onClose: () => void;
}) {
	const frame = useRef<HTMLDivElement>(null);
	const side = useRef<HTMLElement>(null);
	const open = props.side !== undefined;
	const { share, choose } = useShare(props.name, props.start ?? 44, open);
	const latest = useRef(props.onClose);
	latest.current = props.onClose;
	useEffect(() => {
		if (!open) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.defaultPrevented) return;
			if (isTextField(event.target)) return;
			latest.current();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [open]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another thing opened starts at its top, then goes where it is asked to.
	useLayoutEffect(() => {
		side.current?.scrollTo({ top: 0 });
	}, [props.sideKey]);

	// what is read in the side stays at its height as the words take other lines
	const read = useRef<{ words: Element; top: number }>(undefined);
	const holdPlace = () => {
		const box = side.current?.getBoundingClientRect();
		const words =
			box &&
			document.elementFromPoint(box.left + box.width / 3, box.top + READ_FROM);
		read.current =
			words && side.current?.contains(words)
				? { words, top: words.getBoundingClientRect().top }
				: undefined;
	};
	const keepPlace = () => {
		const { words, top } = read.current ?? {};
		if (side.current && words && top !== undefined)
			side.current.scrollTop += words.getBoundingClientRect().top - top;
	};
	const draw = (width: number) =>
		frame.current?.style.setProperty("--side", `${width}%`);
	// biome-ignore lint/correctness/useExhaustiveDependencies: at each width chosen.
	useLayoutEffect(keepPlace, [share]);
	const rest = (next: Share) => {
		holdPlace();
		// drawn here too: let go near where it was, the width is the same and React draws nothing
		draw(next);
		keepPlace();
		choose(next);
	};
	const shareAt = (event: PointerMoved) => {
		const box = frame.current?.getBoundingClientRect();
		return box ? ((box.right - event.clientX) / box.width) * 100 : share;
	};
	return (
		<div className="splitbox">
			<div
				className={[
					"split",
					open && "open",
					open && share === 100 && "full",
					props.short && "short",
				]
					.filter(Boolean)
					.join(" ")}
				style={{ "--side": `${share}%` } as CSSProperties}
				ref={frame}
			>
				<div className="split-list">{props.children}</div>
				{open && (
					// biome-ignore lint/a11y/useSemanticElements: a line the person moves, which no element is.
					<div
						className="split-line"
						role="separator"
						tabIndex={0}
						aria-orientation="vertical"
						aria-label={`width of ${props.label}`}
						aria-valuemin={44}
						aria-valuemax={100}
						aria-valuenow={share}
						title="drag, or ← →"
						data-testid="side-line"
						onPointerDown={(event) => {
							event.currentTarget.setPointerCapture(event.pointerId);
							holdPlace();
						}}
						onPointerMove={(event) => {
							if (!event.currentTarget.hasPointerCapture(event.pointerId))
								return;
							draw(Math.min(100, Math.max(30, shareAt(event))));
							keepPlace();
						}}
						onPointerUp={(event) => rest(stepNearest(shareAt(event)))}
						onPointerCancel={() => rest(share)}
						onKeyDown={(event: KeyPressed) => {
							const next = stepFrom(share, event.key);
							if (next === undefined) return;
							event.preventDefault();
							rest(next);
						}}
					/>
				)}
				{open && (
					<aside
						className="split-side"
						aria-label={props.label}
						data-component="inspector"
						data-testid="inspector"
						ref={side}
					>
						{props.side}
					</aside>
				)}
			</div>
		</div>
	);
}

/** Under the side's own sticky lines: where reading is. */
const READ_FROM = 90;

/** The side something is drawn in: what scrolls it. */
export const sideOf = (element: Element | null | undefined) =>
	element?.closest<HTMLElement>(".split-side") ?? undefined;
