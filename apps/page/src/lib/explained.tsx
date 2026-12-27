// A word or a figure that says what it is: pointed at or reached by Tab, one or two plain sentences stand under it. One at a
// time; Escape puts it away and leaves open what it stands in.
import {
	type FocusEvent,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import "./explained.css";

const WIDE = 300;
/** As long as one line may get; as wide as a tip that says much. */
const LINE = 480;
/** Kept free between a tip and what it explains, and the window's edge. */
const [GAP, EDGE] = [6, 8];
let putAway: (() => void) | undefined;

/** Where a tip stands: under what it explains, or over it near the window's foot. */
export type TipPlace = {
	left: number;
	top?: number;
	bottom?: number;
	/** What it explains, from the window's top: the tip goes to its other side where it does not fit. */
	beside?: { top: number; bottom: number };
};

/** Where a tip this high has its top, whole in the window: where it was put, else on the other side of what it explains, else
 * as near as the window lets it. */
export function tipTopOf(
	{ top, bottom = 0, beside }: Omit<TipPlace, "left">,
	height: number,
	room: number,
): number {
	const own = top ?? room - bottom - height;
	const isWhole = (at: number) => at >= EDGE && at + height <= room - EDGE;
	const other =
		beside &&
		(top === undefined ? beside.bottom + GAP : beside.top - GAP - height);
	if (isWhole(own)) return own;
	return other !== undefined && isWhole(other)
		? other
		: Math.max(EDGE, Math.min(own, room - EDGE - height));
}

/** Opens and closes one tip; another that opens closes it. */
export function useTip<At>() {
	const [at, setAt] = useState<At>();
	const explained = useRef<Element>(null);
	const hide = useCallback(() => setAt(undefined), []);
	const show = (next: At, by: Element) => {
		explained.current = by;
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
		// what scrolls elsewhere leaves it where it stands
		const onScroll = ({ target }: Event) => {
			if (target instanceof Node && target.contains(explained.current)) hide();
		};
		window.addEventListener("scroll", onScroll, true);
		return () => {
			window.removeEventListener("keydown", onKey, true);
			window.removeEventListener("scroll", onScroll, true);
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
}) => {
	const { beside: _, ...at } = props.at;
	const box = useRef<HTMLDivElement>(null);
	const [top, setTop] = useState<number>();
	// before it is seen: how high it is, only the page knows
	useLayoutEffect(() => {
		if (box.current)
			setTop(tipTopOf(props.at, box.current.offsetHeight, window.innerHeight));
	});
	return createPortal(
		<div
			ref={box}
			role="tooltip"
			id={props.id}
			className="tip"
			style={{
				...(top === undefined ? at : { left: at.left, top }),
				...(props.width ? { width: props.width } : { maxWidth: LINE }),
			}}
		>
			{props.children}
		</div>,
		document.body,
	);
};

/** Under what it explains, or over it near the window's foot or low in a table: what is read next stays in sight. */
function tipPlaceBy(explained: HTMLElement, width = WIDE): TipPlace {
	const box = explained.getBoundingClientRect();
	const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 12));
	const beside = { top: box.top, bottom: box.bottom };
	return !(explained.closest("tbody, dl") && box.top > 160) &&
		box.bottom < window.innerHeight - 140
		? { left, top: box.bottom + GAP, beside }
		: { left, bottom: window.innerHeight - box.top + GAP, beside };
}

/** A control's words, said in the tip while the keyboard is on it (the pointer has its `title`): spread `reached` on it,
 * draw `tip` beside it. */
export function useKeyboardTip(says: string) {
	const id = useId();
	const { at, show, hide } = useTip<TipPlace>();
	return {
		reached: {
			"aria-describedby": at && id,
			onFocus: (event: FocusEvent<HTMLElement>) => {
				if (event.currentTarget.matches(":focus-visible"))
					show(tipPlaceBy(event.currentTarget), event.currentTarget);
			},
			onBlur: hide,
		},
		tip: at && (
			<Tip id={id} at={at} width={WIDE}>
				<span className="tip-lines">{says}</span>
			</Tip>
		),
	};
}

export function Explained(props: {
	says: ReactNode;
	children: ReactNode;
	className?: string;
	/** What it is, for who does not see it: a drawing has no words. */
	label?: string;
	onPress?: () => void;
	/** In a control that does something else: no button of its own, told with that one's focus when it is the one word there,
	 * or the first word there that `isToldFirst`. */
	isInControl?: boolean | undefined;
	/** In a control with several words: the one its focus tells. */
	isToldFirst?: boolean | undefined;
	/** It says much: on longer lines. */
	isWide?: boolean | undefined;
}) {
	const { isInControl, isToldFirst } = props;
	const width = props.isWide ? LINE : WIDE;
	const id = useId();
	const word = useRef<HTMLElement>(null);
	const { at, show, hide } = useTip<TipPlace>();
	const open = () => {
		if (word.current) show(tipPlaceBy(word.current, width), word.current);
	};
	const opens = useRef(open);
	opens.current = open;
	useEffect(() => {
		const control = isInControl && word.current?.closest("button, a");
		if (!control) return;
		// asked at each focus: the words a control holds change while it stays
		const isTold = () => {
			const terms = control.querySelectorAll(".term");
			const told =
				control.querySelector(".term.told-first") ??
				(terms.length === 1 ? terms[0] : undefined);
			return told === word.current;
		};
		const onFocus = () => {
			if (control.matches(":focus-visible") && isTold()) opens.current();
		};
		control.addEventListener("focus", onFocus);
		control.addEventListener("blur", hide);
		return () => {
			control.removeEventListener("focus", onFocus);
			control.removeEventListener("blur", hide);
		};
	}, [isInControl, hide]);
	const own = {
		className: `term${isToldFirst ? " told-first" : ""} ${props.className ?? ""}`,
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
				<Tip id={id} at={at} width={width}>
					{props.says}
				</Tip>
			)}
		</>
	);
}
