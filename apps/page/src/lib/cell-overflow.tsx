// A cut cell shows its full text over the next cells on hover or focus; column widths never change (field-019#D9,
// prototype `cell-overflow`). One overlay for the whole page, mounted once: any element the page cuts with an ellipsis
// is read from where the pointer or the focus is.
import { useEffect, useRef } from "react";
import "./cell-overflow.css";

/** How many ancestors up from the pointer's target are looked at for the cut cell. */
const CELL_DEPTH = 4;

/** Cut, its whole words read elsewhere in sight (`data-read-whole-elsewhere`): no overlay over what stands beside it. */
const isCut = (element: Element, overlay: HTMLElement): boolean => {
	if (!(element instanceof HTMLElement) || element === overlay) return false;
	if (element.dataset.readWholeElsewhere !== undefined) return false;
	if (!element.textContent?.trim()) return false;
	return (
		getComputedStyle(element).textOverflow === "ellipsis" &&
		element.scrollWidth > element.clientWidth + 1
	);
};

/** The cut cell at a target: the target or one of its nearest ancestors. */
const cutCellAt = (target: EventTarget | null, overlay: HTMLElement) => {
	let element = target instanceof Element ? target : null;
	for (let depth = 0; element && depth < CELL_DEPTH; depth++) {
		if (isCut(element, overlay)) return element as HTMLElement;
		element = element.parentElement;
	}
	return null;
};

/** The cut cell inside a focused row, when focus is on the row. */
const cutCellWithin = (target: EventTarget | null, overlay: HTMLElement) =>
	cutCellAt(target, overlay) ??
	(target instanceof HTMLElement
		? ([...target.querySelectorAll("*")].find((element) =>
				isCut(element, overlay),
			) as HTMLElement | undefined)
		: undefined) ??
	null;

function showOver(cell: HTMLElement, overlay: HTMLElement) {
	const box = cell.getBoundingClientRect();
	overlay.style.font = getComputedStyle(cell).font;
	overlay.textContent = cell.textContent?.trim() ?? "";
	overlay.style.left = `${Math.max(8, box.left - 8)}px`;
	overlay.style.top = `${box.top - 3}px`;
	overlay.hidden = false;
	const shown = overlay.getBoundingClientRect();
	if (shown.right > innerWidth - 8)
		overlay.style.left = `${Math.max(8, innerWidth - 8 - shown.width)}px`;
	if (shown.bottom > innerHeight - 8)
		overlay.style.top = `${Math.max(8, innerHeight - 8 - shown.height)}px`;
}

export function CellOverflow() {
	const overlayRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const overlay = overlayRef.current;
		if (!overlay) return;
		let shown: { cell: HTMLElement; top: number } | undefined;
		const hide = () => {
			overlay.hidden = true;
			shown = undefined;
		};
		const reveal = (cell: HTMLElement | null) => {
			if (!cell) return hide();
			showOver(cell, overlay);
			shown = { cell, top: cell.getBoundingClientRect().top };
		};
		// a list that takes rows in above keeps what is read in its place by scrolling: the cell did not move
		const onScroll = () => {
			if (shown?.cell.getBoundingClientRect().top !== shown?.top) hide();
		};
		const onOver = (event: MouseEvent) =>
			reveal(cutCellAt(event.target, overlay));
		const onFocus = (event: FocusEvent) =>
			// a menu opens with its current row focused: nothing is to cover the row's other figures
			reveal(
				event.target instanceof Element && event.target.closest('[role="menu"]')
					? null
					: cutCellWithin(event.target, overlay),
			);
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") hide();
		};
		document.addEventListener("mouseover", onOver);
		document.addEventListener("focusin", onFocus);
		document.addEventListener("scroll", onScroll, true);
		document.addEventListener("mouseleave", hide);
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("mouseover", onOver);
			document.removeEventListener("focusin", onFocus);
			document.removeEventListener("scroll", onScroll, true);
			document.removeEventListener("mouseleave", hide);
			document.removeEventListener("keydown", onKey);
		};
	}, []);
	return (
		<div
			ref={overlayRef}
			className="cell-overflow"
			data-component="cell-overflow"
			role="tooltip"
			hidden
		/>
	);
}
