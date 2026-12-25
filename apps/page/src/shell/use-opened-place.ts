import { useEffect, useState } from "react";
import { isPageKey } from "../lib/page-key";

/** Which keyboard place is open: `g` the graphs, `/` the address field (see-graph#D27); `filter`, their button pressed. */
export function useOpenedPlace(): {
	place: "graphs" | "filter" | "address" | null;
	close: () => void;
	openAddress: () => void;
	openFilter: () => void;
} {
	const [place, setPlace] = useState<"graphs" | "filter" | "address" | null>(
		null,
	);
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
		openFilter: () => setPlace("filter"),
	};
}
