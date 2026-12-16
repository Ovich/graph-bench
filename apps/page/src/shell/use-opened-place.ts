import { useEffect, useState } from "react";
import { isPageKey } from "../lib/page-key";

/** Which keyboard place is open: `g` the graph switcher, `/` the address field (see-graph#D27). */
export function useOpenedPlace(): {
	place: "graphs" | "address" | null;
	close: () => void;
	openAddress: () => void;
	openGraphs: () => void;
} {
	const [place, setPlace] = useState<"graphs" | "address" | null>(null);
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			// a tool that took the key (State's `/` filter) keeps it
			if (event.defaultPrevented || !isPageKey(event)) return;
			if (event.key === "g") {
				event.preventDefault();
				setPlace("graphs");
			}
			if (event.key === "/") {
				event.preventDefault();
				setPlace("address");
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
	return {
		place,
		close: () => setPlace(null),
		openAddress: () => setPlace("address"),
		openGraphs: () => setPlace("graphs"),
	};
}
