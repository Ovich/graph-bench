// Whether the rail is folded to its icons: by itself in a narrow window, as ever; pressed, it stays as the human put it.
import { useEffect, useState } from "react";
import { isPageKey } from "../lib/page-key";

export const FOLD_RAIL_KEY = "m";
const KEPT = "graph-bench.rail";
/** At 1024 the rail stays whole, its versions, ports, servers and cap in words, as the prototype (GP1 GUI-14). */
const NARROW = "(max-width: 1023px)";

export function useRailFolded(): { folded: boolean; toggle: () => void } {
	const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches);
	const [chosen, setChosen] = useState(() => localStorage.getItem(KEPT));
	const folded = chosen ? chosen === "folded" : narrow;
	useEffect(() => {
		const query = matchMedia(NARROW);
		const follow = () => setNarrow(query.matches);
		query.addEventListener("change", follow);
		return () => query.removeEventListener("change", follow);
	}, []);
	const toggle = () => {
		// back to what the window does by itself is no choice any more
		const next = !folded === narrow ? "" : folded ? "open" : "folded";
		localStorage.setItem(KEPT, next);
		setChosen(next);
	};
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.defaultPrevented || !isPageKey(event)) return;
			if (event.key === FOLD_RAIL_KEY) toggle();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	});
	return { folded, toggle };
}
