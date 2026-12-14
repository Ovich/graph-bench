// A word or a figure that says what it is: pointed at or reached by Tab, one or two plain sentences stand under it. One at a
// time; Escape puts it away and leaves open what it stands in.
import {
	type ReactNode,
	useCallback,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import "./explained.css";

const WIDE = 300;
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
	width: number;
	children: ReactNode;
}) =>
	createPortal(
		<div
			role="tooltip"
			id={props.id}
			className="tip"
			style={{ ...props.at, width: props.width }}
		>
			{props.children}
		</div>,
		document.body,
	);

export function Explained(props: {
	says: ReactNode;
	children: ReactNode;
	className?: string;
	onPress?: () => void;
}) {
	const id = useId();
	const word = useRef<HTMLButtonElement>(null);
	const { at, show, hide } = useTip<TipPlace>();
	const open = () => {
		const box = word.current?.getBoundingClientRect();
		if (!box) return;
		// the first word of a line in a table: at its left, so that the lines under it stay read
		const left = box.left - WIDE - 12;
		if (left > 8 && word.current?.closest("tbody th, dt"))
			return show({ left, top: Math.min(box.top, window.innerHeight - 140) });
		const under = Math.max(
			8,
			Math.min(box.left, window.innerWidth - WIDE - 12),
		);
		show(
			box.bottom < window.innerHeight - 140
				? { left: under, top: box.bottom + 6 }
				: { left: under, bottom: window.innerHeight - box.top + 6 },
		);
	};
	return (
		<>
			<button
				type="button"
				ref={word}
				className={`term ${props.className ?? ""}`}
				aria-describedby={at && id}
				onMouseEnter={open}
				onMouseLeave={hide}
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
			{at && (
				<Tip id={id} at={at} width={WIDE}>
					{props.says}
				</Tip>
			)}
		</>
	);
}
