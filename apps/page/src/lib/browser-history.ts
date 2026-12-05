// The browser's Back and Forward over the page's own places: a place the person moves to is a new entry, a place the
// page moves to by itself replaces the current one; Back or Forward hands the place back. Names no product concept.
import { useEffect, useRef } from "react";

interface HistoryEntry<Place> {
	place: Place;
}

/**
 * `place` is written to the history whenever its key changes: pushed when `personMoved`, else replaced. Changes made in
 * one tick are one entry. The URL keeps its path and query (a link's token lives there) and carries the key as its hash.
 */
/** The key the URL's hash carried when the page loaded (a reload, a pasted address), `undefined` with none. */
export function keyAtLoad(): string | undefined {
	const hash = location.hash.slice(1);
	if (!hash) return undefined;
	try {
		return decodeURIComponent(hash);
	} catch {
		return undefined;
	}
}

export function useBrowserHistory<Place>(
	place: Place,
	keyOf: (place: Place) => string,
	personMoved: boolean,
	onRestore: (place: Place) => void,
): void {
	const written = useRef<string | null>(null);
	const restored = useRef<string | null>(null);
	const pending = useRef<{ push: boolean } | null>(null);
	const latest = useRef({ place, keyOf, onRestore });
	latest.current = { place, keyOf, onRestore };
	const key = keyOf(place);

	useEffect(() => {
		if (key === written.current) return;
		if (key === restored.current) {
			restored.current = null;
			written.current = key;
			return;
		}
		const push = written.current !== null && personMoved;
		if (pending.current) {
			pending.current.push ||= push;
			return;
		}
		pending.current = { push };
		setTimeout(() => {
			const write = pending.current;
			pending.current = null;
			const now = latest.current;
			const nowKey = now.keyOf(now.place);
			if (!write || nowKey === written.current) return;
			const entry: HistoryEntry<Place> = { place: now.place };
			const url = `${location.pathname}${location.search}#${encodeURIComponent(nowKey)}`;
			if (write.push) history.pushState(entry, "", url);
			else history.replaceState(entry, "", url);
			written.current = nowKey;
		}, 0);
	}, [key, personMoved]);

	useEffect(() => {
		const onPop = (event: PopStateEvent) => {
			const entry = event.state as HistoryEntry<Place> | null;
			if (!entry || !("place" in entry)) return;
			const now = latest.current;
			restored.current = now.keyOf(entry.place);
			now.onRestore(entry.place);
		};
		window.addEventListener("popstate", onPop);
		return () => window.removeEventListener("popstate", onPop);
	}, []);
}
