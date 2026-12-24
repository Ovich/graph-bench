// The left menu's width, the person's to choose: kept in the browser, between what its words need and what the page can
// spare (runs-cases-waves#D21).
import { useState } from "react";

const LEAST = 208;
const MOST = 420;
/** What one press of an arrow moves its edge by. */
const KEY_STEP = 16;
const KEPT = "graph-bench.rail-width";

export const MENU_WIDTHS = { least: LEAST, most: MOST };

export const widthIn = (asked: number): number =>
	Math.round(Math.max(LEAST, Math.min(MOST, asked)));

export function widthByKey(width: number, key: string): number | undefined {
	const by = { ArrowLeft: -KEY_STEP, ArrowRight: KEY_STEP }[key];
	return by === undefined ? undefined : widthIn(width + by);
}

export function useMenuWidth(): {
	width: number;
	choose: (width: number) => void;
} {
	const [width, setWidth] = useState(() =>
		widthIn(Number(localStorage.getItem(KEPT))),
	);
	const choose = (next: number) => {
		setWidth(next);
		localStorage.setItem(KEPT, String(next));
	};
	return { width, choose };
}
