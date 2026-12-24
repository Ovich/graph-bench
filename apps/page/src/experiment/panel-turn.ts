// A panel opened or closed, followed by the eye and the keyboard: the row it came from stays where it was, and the keyboard
// goes to the head of what opened, or back to the row that had opened it. Nothing slides: the page moves only for the
// loader and the pulse (tests/conventions/two-motions).
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import type { Pane } from "./panes";

/** The row each list has open, by what it is named with there. */
export interface OpenRows {
	versions?: string;
	version?: string;
}

interface Seen {
	/** The rows to hold, each with its place. */
	rows: { row: Element; panel: Element; top: number }[];
	/** The list whose row the keyboard goes back to, when it isn't that of what closes. */
	backTo?: keyof OpenRows;
}

const rowIn = (frame: Element, pane: keyof OpenRows, name?: string) =>
	name === undefined
		? null
		: frame.querySelector<HTMLElement>(
				pane === "versions"
					? `[data-pane="versions"] [data-line="${CSS.escape(name)}"]`
					: `[data-pane="version"] [data-pair="${CSS.escape(name)}"]`,
			);

const headIn = (frame: Element, pane: Pane) =>
	frame.querySelector<HTMLElement>(`[data-pane="${pane}"] .xp-top`);

/**
 * Called before a panel opens or closes, with the rows of what is being opened, it sees where the rows stand; once the
 * panels have changed, the rest is done. `panes`: the panels open, the deepest last; `backTo`: the list that is asked for.
 */
export function usePanelTurn(
	frame: RefObject<HTMLElement | null>,
	panes: readonly Pane[],
	open: OpenRows,
): (opening?: OpenRows, backTo?: keyof OpenRows) => void {
	const depth = panes.length;
	const deepest = panes.at(-1) ?? "versions";
	const seen = useRef<Seen>(undefined);
	const last = useRef({ depth, open });
	/** Where the keyboard goes once it is there: a panel's head is drawn when what it holds is read. */
	const goesTo = useRef<() => HTMLElement | null | undefined>(undefined);
	const look = useRef<(opening?: OpenRows, backTo?: keyof OpenRows) => void>(
		() => {},
	);
	look.current = (opening = {}, backTo) => {
		const box = frame.current;
		if (!box) return;
		seen.current = {
			...(backTo ? { backTo } : {}),
			rows: (["versions", "version"] as const).flatMap((pane) => {
				const row = rowIn(box, pane, opening[pane] ?? open[pane]);
				const panel = row?.closest("[data-pane]");
				// one read from its top stays there: what it is of is not pushed out of sight
				return row?.checkVisibility() && panel?.scrollTop
					? [{ row, panel, top: row.getBoundingClientRect().top }]
					: [];
			}),
		};
	};

	// Back and Forward turn the panels too
	useEffect(() => {
		const onPop = () => look.current();
		addEventListener("popstate", onPop);
		return () => removeEventListener("popstate", onPop);
	}, []);

	useLayoutEffect(() => {
		const was = last.current;
		last.current = { depth, open };
		const box = frame.current;
		if (!box || was.depth === depth) return;
		const before = seen.current;
		seen.current = undefined;
		for (const { row, panel, top } of before?.rows ?? [])
			if (row.checkVisibility())
				panel.scrollTop += row.getBoundingClientRect().top - top;
		const isDeeper = depth > was.depth;
		const list = before?.backTo ?? (depth === 1 ? "versions" : "version");
		const isAnother = depth > 1 && open.versions !== was.open.versions;
		goesTo.current =
			isDeeper || isAnother
				? () => headIn(box, deepest)
				: () => rowIn(box, list, was.open[list]) ?? headIn(box, list);
		// turned from the version's own head: the keyboard is where it was
		if (isAnother && !isDeeper) {
			const at = document.activeElement;
			if (at?.closest('[data-pane="version"]')) goesTo.current = undefined;
		}
	});

	useEffect(() => {
		const to = goesTo.current?.();
		if (!to) return;
		goesTo.current = undefined;
		to.focus({ preventScroll: true });
	});
	return (opening, backTo) => look.current(opening, backTo);
}
