// The browser's Back and Forward over the page's own places: a place the page is moved to is a new entry; Back, Forward
// and an address typed over another hand the place back, read from the URL's hash as at load. Names no product concept.
import { useEffect, useRef } from "react";

/** The key the URL's hash carries (as the page loads, or after Back, Forward or a typed address), `undefined` with none. */
export function keyInAddress(): string | undefined {
	const hash = location.hash.slice(1);
	if (!hash) return undefined;
	try {
		return decodeURIComponent(hash);
	} catch {
		return undefined;
	}
}

/**
 * `place` is written to the URL's hash whenever its key changes: pushed after the first, so Back returns. Changes made in
 * one tick are one entry. The URL keeps its path and query. A hash that changes by itself (Back, Forward, an address
 * typed over another) is read by `placeOfKey` and given to `onRestore`; one it cannot read is left as it is. Where
 * `isStep` says two keys are steps of one reading, the later takes the entry of the first: Back leaves the reading.
 */
export function useBrowserHistory<Place>(
	place: Place,
	keyOf: (place: Place) => string,
	placeOfKey: (key: string) => Place | undefined,
	onRestore: (place: Place) => void,
	isStep: (from: string, to: string) => boolean = () => false,
): void {
	const written = useRef<string | null>(null);
	const restored = useRef<string | null>(null);
	const pending = useRef(false);
	const latest = useRef({ place, keyOf, placeOfKey, onRestore, isStep });
	latest.current = { place, keyOf, placeOfKey, onRestore, isStep };
	const key = keyOf(place);

	useEffect(() => {
		if (key === written.current) return;
		if (key === restored.current) {
			restored.current = null;
			written.current = key;
			return;
		}
		if (pending.current) return;
		pending.current = true;
		setTimeout(() => {
			pending.current = false;
			const now = latest.current;
			const nowKey = now.keyOf(now.place);
			if (nowKey === written.current) return;
			const url = `${location.pathname}${location.search}#${encodeURIComponent(nowKey)}`;
			if (written.current === null || now.isStep(written.current, nowKey))
				history.replaceState(null, "", url);
			else history.pushState(null, "", url);
			written.current = nowKey;
		}, 0);
	}, [key]);

	useEffect(() => {
		const onPop = () => {
			const now = latest.current;
			const read = keyInAddress();
			const back = read === undefined ? undefined : now.placeOfKey(read);
			if (back === undefined) return;
			const backKey = now.keyOf(back);
			if (backKey === now.keyOf(now.place)) return;
			restored.current = backKey;
			now.onRestore(back);
		};
		window.addEventListener("popstate", onPop);
		return () => window.removeEventListener("popstate", onPop);
	}, []);
}
