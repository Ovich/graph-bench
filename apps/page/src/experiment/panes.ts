// The experiment page's panels, as Finder shows folders: its versions, one of them, one of its cases. As many stand side by
// side as the window has room for, the deepest always among them; how wide each is, the person drags, and it is kept.
import { useCallback, useState, useSyncExternalStore } from "react";
import type { ExperimentPlace } from "./experiment-places";

export type Pane = "versions" | "version" | "case";

/** From these window widths on, two panels stand side by side, then three. */
const TWO_FROM = 900;
const THREE_FROM = 1900;

export const roomIn = (windowWidth: number): number =>
	windowWidth >= THREE_FROM ? 3 : windowWidth >= TWO_FROM ? 2 : 1;

/** The panels shown at a place: down to the case when one is opened, or when there is room for it anyway. */
export function panesAt(place: ExperimentPlace, room: number): Pane[] {
	const all: Pane[] = ["versions", "version", "case"];
	const depth = place.pair
		? 3
		: place.comparison !== undefined || room > 1
			? Math.max(2, room)
			: 1;
	return all.slice(Math.max(0, depth - room), depth);
}

/** Where Escape goes: out of what the window shows a panel for, then out of the experiment. */
export function placeAbove(
	{ experiment, comparison, pair }: ExperimentPlace,
	room: number,
): ExperimentPlace | undefined {
	if (pair && room < 3)
		return { experiment, ...(comparison === undefined ? {} : { comparison }) };
	if (comparison !== undefined && room === 1) return { experiment };
	return undefined;
}

const onResize = (changed: () => void) => {
	addEventListener("resize", changed);
	return () => removeEventListener("resize", changed);
};

export const useRoom = (): number =>
	useSyncExternalStore(
		onResize,
		() => roomIn(innerWidth),
		() => 3,
	);

/** No panel goes under this share of the width. */
const LEAST_SHARE = 0.22;
/** What an arrow key moves a line by. */
const KEY_STEP = 0.02;

const evenShares = (count: number): number[] => Array(count).fill(1 / count);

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

export const sharesKeyOf = (count: number) =>
	`gbench.experiment.panels.${count}`;

/** The widths kept for so many panels, or the same for each. */
export function keptShares(
	count: number,
	storage?: Pick<Storage, "getItem">,
): number[] {
	try {
		const held = JSON.parse(storage?.getItem(sharesKeyOf(count)) ?? "");
		const isWhole =
			Array.isArray(held) &&
			held.length === count &&
			held.every((each) => typeof each === "number" && each > 0) &&
			Math.abs(held.reduce((sum, each) => sum + each, 0) - 1) < 0.01;
		return isWhole ? held : evenShares(count);
	} catch {
		return evenShares(count);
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

/** Each panel's share, and what makes the line after one of them move: the pointer, ← and →, twice for where it began. */
export function usePanelShares(count: number) {
	const [held, setHeld] = useState<Record<number, number[]>>({});
	const shares = held[count] ?? keptShares(count, storageOf());
	const keep = useCallback(
		(next: number[]) => {
			setHeld((before) => ({ ...before, [count]: next }));
			storageOf()?.setItem(sharesKeyOf(count), JSON.stringify(next));
		},
		[count],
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
		onDoubleClick: () => keep(evenShares(count)),
	});
	return { shares, lineAfter };
}
