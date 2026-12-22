// The browser's Back and Forward over the page's own places: a place the page is moved to is a new entry; Back, Forward
// and an address typed over another hand the place back, read from the URL's hash as at load. Names no product concept.
import { OPEN_AT_PARAM } from "@graph-bench/contracts";
import { useEffect, useRef } from "react";

/** The key the URL's hash carries (as the page loads, or after Back, Forward or a typed address); with none, the place the
 * index opened it at (`?at=exp:3`, an experiment under way, W-11); `undefined` with neither. */
export function keyInAddress(): string | undefined {
	const hash =
		location.hash.slice(1) ||
		(new URLSearchParams(location.search).get(OPEN_AT_PARAM) ?? "");
	if (!hash) return undefined;
	try {
		return decodeURIComponent(hash);
	} catch {
		return undefined;
	}
}

/** Whether the person has pressed or typed anything on the page since it loaded: before, the page moves on its own. */
let isAsked = false;
if (typeof window !== "undefined")
	for (const kind of ["pointerdown", "keydown"])
		window.addEventListener(
			kind,
			() => {
				isAsked = true;
			},
			{ capture: true, once: true },
		);

/**
 * `place` is written to the URL's hash whenever its key changes: pushed once the person has moved the page, so Back
 * returns; where the page moves on its own before (its landing), the entry is replaced, so Back leaves it (V2-16). Changes made in
 * one tick are one entry. The URL keeps its path and query. A hash that changes by itself (Back, Forward, an address
 * typed over another) is read by `placeOfKey` and given to `onRestore`; one it cannot read is left as it is. Where
 */
export function useBrowserHistory<Place>(
	place: Place,
	keyOf: (place: Place) => string,
	placeOfKey: (key: string) => Place | undefined,
	onRestore: (place: Place) => void,
	/** A hash the page did not write: a link or one typed in the browser's bar. */
	onUnknown?: (key: string) => void,
): void {
	const written = useRef<string | null>(null);
	const restored = useRef<string | null>(null);
	const pending = useRef(false);
	const latest = useRef({ place, keyOf, placeOfKey, onRestore, onUnknown });
	latest.current = { place, keyOf, placeOfKey, onRestore, onUnknown };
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
			if (written.current === null || !isAsked)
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
			if (back === undefined) {
				if (read !== undefined) now.onUnknown?.(read);
				return;
			}
			const backKey = now.keyOf(back);
			if (backKey === now.keyOf(now.place)) return;
			restored.current = backKey;
			now.onRestore(back);
		};
		window.addEventListener("popstate", onPop);
		return () => window.removeEventListener("popstate", onPop);
	}, []);
}
