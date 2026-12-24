// The experiment page's panels, as Finder shows folders: its versions, one of them, one of its cases. One opens only when
// it is asked for; the deepest two stand side by side, or the deepest alone in a narrow window; how wide each is, the
// person drags, and it is kept.
import { useCallback, useState, useSyncExternalStore } from "react";
import {
	caseOpenIn,
	type ExperimentPlace,
	openedIn,
} from "./experiment-places";

export type Pane = "versions" | "version" | "case";

const PANES: readonly Pane[] = ["versions", "version", "case"];

/** From this window width on, two panels stand side by side. */
const TWO_FROM = 900;

export const roomIn = (windowWidth: number): number =>
	windowWidth >= TWO_FROM ? 2 : 1;

/** The panels open at a place, as deep as its address says. */
export function panesOpen(
	place: ExperimentPlace,
	hasVersions: boolean,
): readonly Pane[] {
	// before any version there is none to stand between the cases and the original's answers (runs-cases-waves#D8)
	const isCaseOpen = caseOpenIn(place) !== undefined;
	if (!hasVersions) return isCaseOpen ? ["versions", "case"] : ["versions"];
	return PANES.slice(0, isCaseOpen ? 3 : openedIn(place) === undefined ? 1 : 2);
}

/** Those of them in sight: the deepest, as many as there is room for. */
export const panesAt = (open: readonly Pane[], room: number): readonly Pane[] =>
	open.slice(-room);

/** Where the deepest panel closes to; none once the versions are alone. */
export function placeAbove(
	{ pair, caseName, ...version }: ExperimentPlace,
	hasVersions: boolean,
): ExperimentPlace | undefined {
	const isCaseOpen = caseOpenIn({ pair, caseName }) !== undefined;
	if (!hasVersions)
		return isCaseOpen ? { experiment: version.experiment } : undefined;
	if (isCaseOpen) return version;
	return openedIn(version) === undefined
		? undefined
		: { experiment: version.experiment };
}

const onResize = (changed: () => void) => {
	addEventListener("resize", changed);
	return () => removeEventListener("resize", changed);
};

export const useRoom = (): number =>
	useSyncExternalStore(
		onResize,
		() => roomIn(innerWidth),
		() => 2,
	);

/** No panel goes under this share of the width. */
const LEAST_SHARE = 0.22;
/** What an arrow key moves a line by. */
const KEY_STEP = 0.02;

/** From this window width on, a case is read whole in less than half. */
const WIDE_FROM = 1200;

const useIsWide = (): boolean =>
	useSyncExternalStore(
		onResize,
		() => innerWidth >= WIDE_FROM,
		() => true,
	);

/** Before the person moved the line: a version is given more than the list it was opened from; beside a case, in a wide
 * window, what the menu of versions took of it; any other two, the same. */
const firstShares = (panes: readonly Pane[], isWide: boolean): number[] => {
	const [left, right] = panes;
	if (left === "versions" && right === "version") return [0.38, 0.62];
	if (left === "version" && right === "case" && isWide) return [0.55, 0.45];
	return panes.map(() => 1 / panes.length);
};

/** The shares with the line after panel `line` moved by `by`; only the two panels beside it change. */
export function sharesMoved(
	shares: readonly number[],
	line: number,
	by: number,
): number[] {
	const [left = 0, right = 0] = [shares[line], shares[line + 1]];
	const least = Math.min(LEAST_SHARE, left, right);
	const next = Math.max(least, Math.min(left + right - least, left + by));
	return shares.map((share, at) =>
		at === line ? next : at === line + 1 ? left + right - next : share,
	);
}

export const sharesKeyOf = (panes: readonly Pane[]) =>
	`gbench.experiment.panels.${panes.join("+")}`;

/** The widths kept for these panels, or those they first have. */
export function keptShares(
	panes: readonly Pane[],
	isWide: boolean,
	storage?: Pick<Storage, "getItem">,
): number[] {
	try {
		const held = JSON.parse(storage?.getItem(sharesKeyOf(panes)) ?? "");
		const isWhole =
			Array.isArray(held) &&
			held.length === panes.length &&
			held.every((each) => typeof each === "number" && each > 0) &&
			Math.abs(held.reduce((sum, each) => sum + each, 0) - 1) < 0.01;
		return isWhole ? held : firstShares(panes, isWide);
	} catch {
		return firstShares(panes, isWide);
	}
}

/** A browser that keeps nothing: the widths hold until the page goes. */
const storageOf = (): Storage | undefined => {
	try {
		return globalThis.localStorage;
	} catch {
		return undefined;
	}
};

const VERSION_FOLDED_KEY = "gbench.experiment.versionFolded";

/** Beside a case, the version's panel folded to a strip (T50), kept as the person left it. */
export function useVersionFolded(): [boolean, (folded: boolean) => void] {
	const [isFolded, setFolded] = useState(
		() => storageOf()?.getItem(VERSION_FOLDED_KEY) === "1",
	);
	const keep = useCallback((folded: boolean) => {
		setFolded(folded);
		storageOf()?.setItem(VERSION_FOLDED_KEY, folded ? "1" : "0");
	}, []);
	return [isFolded, keep];
}

/** Each panel's share, and what makes the line after one of them move: the pointer, ← and →, twice for where it began. */
export function usePanelShares(panes: readonly Pane[]) {
	const of = sharesKeyOf(panes);
	const [held, setHeld] = useState<Record<string, number[]>>({});
	const isWide = useIsWide();
	const shares = held[of] ?? keptShares(panes, isWide, storageOf());
	const keep = useCallback(
		(next: number[]) => {
			setHeld((before) => ({ ...before, [of]: next }));
			storageOf()?.setItem(of, JSON.stringify(next));
		},
		[of],
	);
	const lineAfter = (line: number) => ({
		onPointerDown: (event: React.PointerEvent<HTMLElement>) =>
			event.currentTarget.setPointerCapture(event.pointerId),
		onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
			const grip = event.currentTarget;
			if (!grip.hasPointerCapture(event.pointerId)) return;
			const frame = grip.parentElement?.getBoundingClientRect();
			const box = grip.getBoundingClientRect();
			if (frame?.width)
				keep(
					sharesMoved(
						shares,
						line,
						(event.clientX - (box.left + box.width / 2)) / frame.width,
					),
				);
		},
		onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
			const by = { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP }[event.key];
			if (by === undefined) return;
			event.preventDefault();
			keep(sharesMoved(shares, line, by));
		},
		onDoubleClick: () => keep(firstShares(panes, isWide)),
	});
	return { shares, lineAfter };
}
