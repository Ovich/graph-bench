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

/** The key as the URL's hash carries it, readable: `/`, `?`, `=` and `:` stay as typed (L-5); `keyInAddress` reads it back. */
export const hashOfKey = (key: string): string =>
	encodeURI(key).replaceAll("#", "%23");

/** Whether the person has pressed or typed anything on the page since the last entry was written: before, the page moves on its own. */
let isAskedSinceWritten = false;
if (typeof window !== "undefined")
	for (const kind of ["pointerdown", "keydown"])
		window.addEventListener(
			kind,
			() => {
				isAskedSinceWritten = true;
			},
			{ capture: true },
		);

/** The page is about to leave, by itself, a place the person had chosen: Back returns there, as after a press of theirs. */
export const nextIsAnEntry = (): void => {
	isAskedSinceWritten = true;
};

/**
 * `place` is written to the URL's hash whenever its key changes: pushed when the person has pressed or typed since the
 * last entry, so Back returns; where the page moves on its own (its landing, a run or a tool it settles on after the
 * person's move, L-5), the entry is replaced, so Back leaves it (V2-16). Changes made in one tick are one entry. The URL
 * keeps its path and query. A hash that changes by itself (Back, Forward, an address typed over another) is read by
 * `placeOfKey` and given to `onRestore`; one it cannot read is left as it is.
 */
export function useBrowserHistory<Place>(
	place: Place,
	keyOf: (place: Place) => string,
	placeOfKey: (key: string) => Place | undefined,
	onRestore: (place: Place) => void,
	/** A hash the page did not write: a link or one typed in the browser's bar. */
	onUnknown?: (key: string) => void,
	/** Two keys of one place, as letters are typed: the entry is written over, never one for each. */
	isSamePlace: (one: string, other: string) => boolean = () => false,
): void {
	const written = useRef<string | null>(null);
	const restored = useRef<string | null>(null);
	const pending = useRef(false);
	const latest = useRef({
		place,
		keyOf,
		placeOfKey,
		onRestore,
		onUnknown,
		isSamePlace,
	});
	latest.current = {
		place,
		keyOf,
		placeOfKey,
		onRestore,
		onUnknown,
		isSamePlace,
	};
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
			const url = `${location.pathname}${location.search}#${hashOfKey(nowKey)}`;
			if (
				written.current === null ||
				!isAskedSinceWritten ||
				now.isSamePlace(written.current, nowKey)
			)
				history.replaceState(null, "", url);
			else history.pushState(null, "", url);
			isAskedSinceWritten = false;
			written.current = nowKey;
		}, 0);
	}, [key]);

	useEffect(() => {
		const onPop = () => {
			// what the page settles on after Back or Forward replaces the entry it came to
			isAskedSinceWritten = false;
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
