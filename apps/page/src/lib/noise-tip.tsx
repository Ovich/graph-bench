// A mark that explains itself (sequential-testing §4.1 item 5, prototype NoiseTip): pointed at or reached by Tab its tip
// stands beside it, never over it; a tap pins it, so a command in it can be copied; ×, Escape or a press outside closes it.
// Under 900 px the tip is a sheet at the window's foot. One tip at a time.
import {
	type CSSProperties,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import "./noise-tip.css";

/** What a tip says: its title, label · value rows, sentences, a faint line under a rule, commands to copy. */
export interface NoiseTipSays {
	title: ReactNode;
	rows?: readonly (readonly [ReactNode, ReactNode])[];
	says?: readonly ReactNode[];
	how?: ReactNode;
	/** Each a line the person copies: the page drives nothing, it hands the line over. */
	commands?: readonly string[];
	/** A step the tip leads to, last in it: `Open the case →`. */
	act?: { words: string; onAct: () => void };
}

type NoiseTipState = "closed" | "shown" | "pinned";

/** What happens to a mark: pointed at or left, reached or left by the keyboard, tapped, or closed (×, Escape, outside). */
type NoiseTipCause = "point" | "leave" | "focus" | "blur" | "tap" | "close";

/** The tip after what happened: shown while pointed at or reached, pinned by a tap until closed or tapped again. */
export function noiseTipAfter(
	state: NoiseTipState,
	cause: NoiseTipCause,
): NoiseTipState {
	if (cause === "close") return "closed";
	if (state === "pinned") return cause === "tap" ? "closed" : "pinned";
	if (cause === "tap") return "pinned";
	return cause === "point" || cause === "focus" ? "shown" : "closed";
}

/** Narrower than this the tip is a sheet at the window's foot (noise-tip.css says the same). */
const SHEET_BELOW = 900;
const WIDTH = 360;
/** The room a tip needs under its mark; less, and it stands over it. */
const ROOM_UNDER = 220;

type TipPlace = { left?: number; top?: number; bottom?: number };

/** Beside its mark, never over it: under it, or over it where the window ends; kept inside the window. A sheet is placed
 * by noise-tip.css alone. */
function placeBeside(mark: HTMLElement): TipPlace {
	if (window.innerWidth < SHEET_BELOW) return {};
	const box = mark.getBoundingClientRect();
	const left = Math.max(12, Math.min(box.left, window.innerWidth - WIDTH - 12));
	return box.bottom + ROOM_UNDER < window.innerHeight
		? { left, top: box.bottom + 6 }
		: { left, bottom: window.innerHeight - box.top + 6 };
}

let putAway: (() => void) | undefined;

/** A line to copy, with its ⧉ button: `copied` for a moment once it is on the clipboard. */
export function CommandCopy({ line }: { line: string }) {
	const [isCopied, setCopied] = useState(false);
	return (
		<span className="noise-tip-command">
			<code>{line}</code>
			<button
				type="button"
				aria-label={`Copy ${line}`}
				title="Copy"
				onClick={async () => {
					try {
						await navigator.clipboard.writeText(line);
						setCopied(true);
						setTimeout(() => setCopied(false), 1_400);
					} catch {
						// the browser refused the clipboard: the line stays in sight to copy by hand
					}
				}}
			>
				{isCopied ? "copied" : "⧉"}
			</button>
		</span>
	);
}

function TipBox(props: {
	id: string;
	says: NoiseTipSays;
	at: TipPlace;
	isPinned: boolean;
	box: React.RefObject<HTMLDivElement | null>;
	onClose: () => void;
}) {
	const { title, rows, says, how, commands, act } = props.says;
	return createPortal(
		<div
			ref={props.box}
			role="tooltip"
			id={props.id}
			className={`noise-tip${props.isPinned ? " pinned" : ""}`}
			data-component="NoiseTip"
			style={props.at}
		>
			<b className="noise-tip-title">{title}</b>
			{rows && rows.length > 0 && (
				<dl>
					{rows.map(([what, said], at) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a tip's rows never move
						<div key={at}>
							<dt>{what}</dt>
							<dd>{said}</dd>
						</div>
					))}
				</dl>
			)}
			{says?.map((said, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a tip's sentences never move
				<p key={at}>{said}</p>
			))}
			{how && <p className="noise-tip-how">{how}</p>}
			{commands && commands.length > 0 && (
				<div className="noise-tip-commands">
					{commands.map((line) => (
						<CommandCopy key={line} line={line} />
					))}
				</div>
			)}
			{act && (
				<button
					type="button"
					className="noise-tip-act"
					onClick={() => {
						props.onClose();
						act.onAct();
					}}
				>
					{act.words}
				</button>
			)}
			{props.isPinned && (
				<button
					type="button"
					className="noise-tip-close"
					aria-label="close"
					onClick={props.onClose}
				>
					×
				</button>
			)}
		</div>,
		document.body,
	);
}

/** A mark, drawn as a button, and its tip: on hover, focus and tap; pinned by a tap; ×, Escape or outside closes it. A
 * mark that leads somewhere (`onPress`) goes there on a click or Enter; on touch its first tap pins the tip instead. */
export function NoiseTip(props: {
	tip: NoiseTipSays;
	/** The mark's own classes. */
	className?: string;
	/** The mark's `data-component`. */
	component?: string;
	/** What the mark is, for who does not see it. */
	label?: string;
	/** A mark that is also a link: a click or Enter does this; on touch the first tap pins the tip, the next does it. */
	onPress?: () => void;
	/** The mark's own style: a share it is filled by, a cell spanning columns. */
	style?: CSSProperties;
	/** Inside a button (a pair's row): the mark is no button of its own; pointed at it shows its tip, a tap pins it, a
	 * click goes on to the row. */
	isInRow?: boolean;
	/** None: a mark drawn by its classes alone. */
	children?: ReactNode;
}) {
	const id = useId();
	const mark = useRef<HTMLElement>(null);
	const box = useRef<HTMLDivElement>(null);
	const [state, setState] = useState<NoiseTipState>("closed");
	const [at, setAt] = useState<TipPlace>({});
	const close = useCallback(() => setState("closed"), []);
	const pressedBy = useRef<string>("");
	const happen = (cause: NoiseTipCause) => {
		const next = noiseTipAfter(state, cause);
		if (next !== "closed" && mark.current) {
			if (putAway !== close) putAway?.();
			putAway = close;
			setAt(placeBeside(mark.current));
		}
		setState(next);
	};
	const isOpen = state !== "closed";
	const isPinned = state === "pinned";
	useEffect(() => {
		if (!isOpen) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			// the tip has this Escape, not the pane under it
			event.stopImmediatePropagation();
			close();
		};
		const onPress = (event: PointerEvent) => {
			const target = event.target as Node;
			if (mark.current?.contains(target) || box.current?.contains(target))
				return;
			close();
		};
		const onScroll = () => {
			if (!isPinned) return close();
			if (mark.current) setAt(placeBeside(mark.current));
		};
		window.addEventListener("keydown", onKey, true);
		document.addEventListener("pointerdown", onPress, true);
		window.addEventListener("scroll", onScroll, true);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			document.removeEventListener("pointerdown", onPress, true);
			window.removeEventListener("scroll", onScroll, true);
		};
	}, [isOpen, isPinned, close]);
	const tipBox = isOpen && (
		<TipBox
			id={id}
			says={props.tip}
			at={at}
			isPinned={isPinned}
			box={box}
			onClose={() => {
				close();
				mark.current?.focus({ preventScroll: true });
			}}
		/>
	);
	if (props.isInRow)
		return (
			<>
				{/* biome-ignore lint/a11y/useKeyWithClickEvents: its click only keeps a tap that pinned the tip from opening the row; the keyboard reaches the row itself */}
				<span
					ref={mark as RefObject<HTMLSpanElement | null>}
					role="img"
					className={`noise-tip-mark ${props.className ?? ""}`}
					style={props.style}
					data-component={props.component}
					aria-label={props.label}
					aria-describedby={isOpen ? id : undefined}
					onPointerEnter={(event) => {
						if (event.pointerType !== "touch") happen("point");
					}}
					onPointerLeave={(event) => {
						if (event.pointerType !== "touch") happen("leave");
					}}
					onPointerUp={(event) => {
						// a touch has no hover: its tap pins the tip, and opens nothing under it
						if (event.pointerType !== "touch") return;
						event.preventDefault();
						happen("tap");
					}}
					onClick={(event) => {
						if (isPinned) event.stopPropagation();
					}}
				>
					{props.children}
				</span>
				{tipBox}
			</>
		);
	return (
		<>
			<button
				ref={mark as RefObject<HTMLButtonElement | null>}
				type="button"
				className={`noise-tip-mark ${props.className ?? ""}`}
				data-component={props.component}
				aria-label={props.label}
				aria-describedby={isOpen ? id : undefined}
				aria-expanded={isPinned}
				style={props.style}
				onPointerEnter={(event) => {
					// a touch has no hover: its tap pins the tip
					if (event.pointerType !== "touch") happen("point");
				}}
				onPointerLeave={(event) => {
					if (event.pointerType !== "touch") happen("leave");
				}}
				onFocus={() => happen("focus")}
				onBlur={(event) => {
					// into the pinned tip (its copy button) keeps it
					if (!box.current?.contains(event.relatedTarget as Node))
						happen("blur");
				}}
				onPointerDown={(event) => {
					pressedBy.current = event.pointerType;
				}}
				onClick={() => {
					const { onPress } = props;
					const isTouch = pressedBy.current === "touch";
					pressedBy.current = "";
					if (!onPress || (isTouch && state !== "pinned")) return happen("tap");
					close();
					onPress();
				}}
			>
				{props.children}
			</button>
			{tipBox}
		</>
	);
}
