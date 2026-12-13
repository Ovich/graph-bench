// Escape closes one thing at a time: what opened last. A menu or a panel that opens over the page takes its turn here,
// before the pane under it and before the page.
import { type RefObject, useEffect, useRef } from "react";

const open: { close: () => void }[] = [];

let listening = false;
function listen() {
	if (listening) return;
	listening = true;
	window.addEventListener(
		"keydown",
		(event) => {
			if (event.key !== "Escape" || open.length === 0) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			open.at(-1)?.close();
		},
		true,
	);
}

/** While `isOpen`: Escape, or a press outside `root`, closes it. */
export function useDismiss(
	isOpen: boolean,
	root: RefObject<HTMLElement | null>,
	close: () => void,
) {
	const latest = useRef(close);
	latest.current = close;
	useEffect(() => {
		if (!isOpen) return;
		listen();
		const entry = { close: () => latest.current() };
		open.push(entry);
		const outside = (event: MouseEvent) => {
			if (!root.current?.contains(event.target as Node)) latest.current();
		};
		document.addEventListener("mousedown", outside);
		return () => {
			open.splice(open.indexOf(entry), 1);
			document.removeEventListener("mousedown", outside);
		};
	}, [isOpen, root]);
}
