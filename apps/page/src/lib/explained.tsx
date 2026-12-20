// A word or a figure that says what it is: pointed at or reached by Tab, one or two plain sentences stand under it. One at a
// time; Escape puts it away and leaves open what it stands in.
import {
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import "./explained.css";

const WIDE = 300;
/** As long as one line may get. */
const LINE = 480;
let putAway: (() => void) | undefined;

/** Where a tip stands: under what it explains, or over it near the window's foot. */
export type TipPlace = { left: number; top?: number; bottom?: number };

/** Opens and closes one tip; another that opens closes it. */
export function useTip<At>() {
	const [at, setAt] = useState<At>();
	const hide = useCallback(() => setAt(undefined), []);
	const show = (next: At) => {
		if (putAway !== hide) putAway?.();
		putAway = hide;
		setAt(next);
	};
	const shown = at !== undefined;
	useEffect(() => {
		if (!shown) return;
		const onKey = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			event.stopImmediatePropagation();
			hide();
		};
		window.addEventListener("keydown", onKey, true);
		window.addEventListener("scroll", hide, true);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			window.removeEventListener("scroll", hide, true);
		};
	}, [shown, hide]);
	return { at, show, hide };
}

export const Tip = (props: {
	id?: string;
	at: TipPlace;
	/** None: as wide as what it says. */
	width?: number;
	children: ReactNode;
}) =>
	createPortal(
		<div
			role="tooltip"
			id={props.id}
			className="tip"
			style={{
				...props.at,
				...(props.width ? { width: props.width } : { maxWidth: LINE }),
			}}
		>
			{props.children}
		</div>,
		document.body,
	);

export function Explained(props: {
	says: ReactNode;
	children: ReactNode;
	className?: string;
	/** What it is, for who does not see it: a drawing has no words. */
	label?: string;
	onPress?: () => void;
	/** In a control that does something else: no button of its own, told with that one's focus when it is the one word there. */
	isInControl?: boolean | undefined;
}) {
	const { isInControl } = props;
	const id = useId();
	const word = useRef<HTMLElement>(null);
	const { at, show, hide } = useTip<TipPlace>();
	const open = () => {
		const box = word.current?.getBoundingClientRect();
		if (!box) return;
		const left = Math.max(8, Math.min(box.left, window.innerWidth - WIDE - 12));
		show(
			// over a line of a table: what is read next stays in sight
			!(word.current?.closest("tbody, dl") && box.top > 160) &&
				box.bottom < window.innerHeight - 140
				? { left, top: box.bottom + 6 }
				: { left, bottom: window.innerHeight - box.top + 6 },
		);
	};
	const opens = useRef(open);
	opens.current = open;
	useEffect(() => {
		const control = isInControl && word.current?.closest("button, a");
		if (!control || control.querySelectorAll(".term").length > 1) return;
		const onFocus = () => {
			if (control.matches(":focus-visible")) opens.current();
		};
		control.addEventListener("focus", onFocus);
		control.addEventListener("blur", hide);
		return () => {
			control.removeEventListener("focus", onFocus);
			control.removeEventListener("blur", hide);
		};
	}, [isInControl, hide]);
	const own = {
		className: `term ${props.className ?? ""}`,
		"aria-label": props.label,
		"aria-describedby": at && id,
		onMouseEnter: open,
		onMouseLeave: hide,
	};
	return (
		<>
			{isInControl ? (
				<span {...own} ref={word}>
					{props.children}
				</span>
			) : (
				<button
					{...own}
					type="button"
					ref={word as RefObject<HTMLButtonElement>}
					onFocus={open}
					onBlur={hide}
					onClick={() => {
						// what the press opens has the next Escape
						if (props.onPress) hide();
						props.onPress?.();
					}}
				>
					{props.children}
				</button>
			)}
			{at && (
				<Tip id={id} at={at} width={WIDE}>
					{props.says}
				</Tip>
			)}
		</>
	);
}
