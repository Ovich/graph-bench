import { useEffect, useState } from "react";

/** Which keyboard place is open: `g` the graph switcher, `/` the address field (see-graph#D27); the key itself pauses following (D4). */
export function useOpenedPlace(): {
	place: "graphs" | "address" | null;
	close: () => void;
} {
	const [place, setPlace] = useState<"graphs" | "address" | null>(null);
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (
				event.target instanceof HTMLInputElement ||
				event.ctrlKey ||
				event.metaKey ||
				event.altKey
			)
				return;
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
	return { place, close: () => setPlace(null) };
}
