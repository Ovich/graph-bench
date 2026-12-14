// The side's width, in steps: which one is nearest, which one a key leads to, and the one the person last chose.
import { useEffect, useState } from "react";

/** The side's part of the width, in percent. */
const SHARES = [44, 60, 100] as const;
export type Share = (typeof SHARES)[number];

export const stepNearest = (share: number): Share =>
	SHARES.reduce((best, each) =>
		Math.abs(each - share) < Math.abs(best - share) ? each : best,
	);

/** ← gives the side more, → less; at either end it stays. */
export function stepFrom(share: Share, key: string): Share | undefined {
	const by = key === "ArrowLeft" ? 1 : key === "ArrowRight" ? -1 : undefined;
	if (by === undefined) return undefined;
	return SHARES[SHARES.indexOf(share) + by] ?? share;
}

const keyOf = (name: string) => `graph-bench.side.${name}`;

function remembered(name: string): Share | undefined {
	try {
		const held = Number(localStorage.getItem(keyOf(name)));
		return SHARES.find((each) => each === held);
	} catch {
		return undefined;
	}
}

/**
 * The width by name. The whole width is for what is open now: closed, the list is back, and the next thing opens beside
 * it, at the width remembered.
 */
export function useShare(
	name: string,
	start: Share,
	open: boolean,
): { share: Share; choose: (share: Share) => void } {
	const [beside, setBeside] = useState<Share>(() => remembered(name) ?? start);
	const [whole, setWhole] = useState(false);
	useEffect(() => {
		if (!open) setWhole(false);
	}, [open]);
	return {
		share: whole ? 100 : beside,
		choose: (share) => {
			setWhole(share === 100);
			if (share === 100) return;
			setBeside(share);
			try {
				localStorage.setItem(keyOf(name), String(share));
			} catch {
				// a browser that keeps nothing: the width holds until the page goes
			}
		},
	};
}
