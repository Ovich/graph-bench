// A panel opened or closed, followed by the eye and the keyboard: the row it came from stays where it was, what stays in
// sight slides to its new place (the list of versions narrowing to its strip, or growing back from it), and the keyboard
// goes to the head of what opened, or back to the row that had opened it.
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import type { Pane } from "./panes";

/** The time the strip takes to open over the page too (`.xp-side`). */
const SLIDE = { duration: 160, easing: "ease-out" };
/** How far off a panel that was not in sight comes from. */
const ENTERS_FROM = 40;

/** The row each list has open, by what it is named with there. */
export interface OpenRows {
	versions?: string;
	version?: string;
}

interface Seen {
	/** Where each panel in sight stood. */
	places: Map<string, DOMRect>;
	/** The rows to hold, each with its place. */
	rows: { row: Element; panel: Element; top: number }[];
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

const panelsIn = (frame: Element) =>
	[...frame.querySelectorAll<HTMLElement>("[data-pane]")].filter((each) =>
		each.checkVisibility(),
	);

const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** One panel from where it stood to where it stands. */
function slide(panel: HTMLElement, was: DOMRect | undefined, deeper: boolean) {
	const is = panel.getBoundingClientRect();
	const from = (by: number) => `translateX(${by}px)`;
	if (!was)
		panel.animate(
			[
				{ transform: from(deeper ? ENTERS_FROM : -ENTERS_FROM), opacity: 0 },
				{ transform: "none", opacity: 1 },
			],
			SLIDE,
		);
	else if (was.left !== is.left)
		panel.animate(
			[{ transform: from(was.left - is.left) }, { transform: "none" }],
			SLIDE,
		);
	// its content is as wide as when whole: only what is seen of it narrows
	else if (panel.closest(".folded"))
		panel.animate(
			[{ width: `${was.width}px` }, { width: `${is.width}px` }],
			SLIDE,
		);
	else if (was.width < is.width)
		panel.animate(
			[
				{ clipPath: `inset(0 ${is.width - was.width}px 0 0)` },
				{ clipPath: "inset(0)" },
			],
			SLIDE,
		);
}

/**
 * Called before a panel opens or closes, with the rows of what is being opened, it sees where everything stands; once the
 * panels have changed, the rest is done. `depth`: how many panels deep the place is.
 */
export function usePanelTurn(
	frame: RefObject<HTMLElement | null>,
	depth: number,
	open: OpenRows,
): (opening?: OpenRows) => void {
	const seen = useRef<Seen>(undefined);
	const last = useRef({ depth, open });
	/** Where the keyboard goes once it is there: a panel's head is drawn when what it holds is read. */
	const goesTo = useRef<() => HTMLElement | null | undefined>(undefined);
	const look = useRef<(opening?: OpenRows) => void>(() => {});
	look.current = (opening = {}) => {
		const box = frame.current;
		if (!box) return;
		seen.current = {
			places: new Map(
				panelsIn(box).map((each) => [
					`${each.dataset.pane}`,
					each.getBoundingClientRect(),
				]),
			),
			rows: (["versions", "version"] as const).flatMap((pane) => {
				const row = rowIn(box, pane, opening[pane] ?? open[pane]);
				const panel = row?.closest("[data-pane]");
				return row?.checkVisibility() && panel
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
		if (before && !isStill())
			for (const each of panelsIn(box))
				slide(each, before.places.get(`${each.dataset.pane}`), isDeeper);
		const list = depth === 1 ? "versions" : "version";
		const isAnother = depth > 1 && open.versions !== was.open.versions;
		goesTo.current =
			isDeeper || isAnother
				? () => headIn(box, depth === 3 ? "case" : "version")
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
	return (opening) => look.current(opening);
}
