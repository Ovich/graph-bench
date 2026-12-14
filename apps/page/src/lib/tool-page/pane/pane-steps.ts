// What an opened thing is made of, a row at a time: its body says where it is, the pane's head and its keys go on from
// there. ↑ and ↓ are the pane's wherever the focus is, and so are the keys that scroll; never while something is typed, a
// menu is open or the line between the two sides is moved.
import { createContext, useContext, useEffect, useRef } from "react";
import { isPageKey } from "../../page-key";

export interface PaneSteps {
	/** `pair`, `case`: rows of the pane itself; absent, the rows beside it. */
	what?: string;
	/** From 0; -1 while none is opened. */
	at: number;
	of: number;
	go: (by: 1 | -1) => void;
}
const Told = createContext<(steps: PaneSteps | undefined) => void>(
	() => undefined,
);
export const PaneStepsTold = Told.Provider;

/** Said by the body of a pane, while it has rows; `open` draws the one at a place. */
export function usePaneSteps(
	what: string,
	at: number,
	of: number,
	open: (to: number) => void,
): void {
	const tell = useContext(Told);
	// from where it is now: pressed quickly, the head may know the place before
	const latest = useRef({ at, of, open });
	latest.current = { at, of, open };
	useEffect(() => {
		const go = (by: 1 | -1) => {
			const now = latest.current;
			const to = now.at + by;
			if (to >= 0 && to < now.of) now.open(to);
		};
		tell({ what, at, of, go });
	}, [tell, what, at, of]);
	useEffect(() => () => tell(undefined), [tell]);
}

const ELSEWHERE = '[role="menu"], [role="dialog"], .labmenu, .cp-pairs';
/** With the steps of what is opened; `undefined` while nothing is, or where the rows are those beside it. */
export function usePaneKeys(steps: PaneSteps | undefined) {
	const latest = useRef(steps);
	latest.current = steps;
	const isOpen = steps !== undefined;
	useEffect(() => {
		if (!isOpen) return;
		const onKey = (event: KeyboardEvent) => {
			const { key, target } = event;
			if (!isPageKey(event) || document.querySelector(ELSEWHERE)) return;
			const side = document.querySelector(".split.open > .split-side");
			const page = (side?.clientHeight ?? 0) * 0.8;
			const scroll = {
				PageUp: -page,
				PageDown: page,
				" ": event.shiftKey ? -page : page,
				Home: -Number.MAX_SAFE_INTEGER,
				End: Number.MAX_SAFE_INTEGER,
			}[key];
			const by = ({ ArrowUp: -1, ArrowDown: 1 } as const)[key];
			if (scroll === undefined && by === undefined) return;
			event.preventDefault();
			event.stopPropagation();
			// the line between the two sides has ← and → alone
			if (target instanceof Element && target.closest('[role="separator"]'))
				return;
			if (scroll !== undefined) return side?.scrollBy({ top: scroll });
			if (by) latest.current?.go(by);
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [isOpen]);
}
