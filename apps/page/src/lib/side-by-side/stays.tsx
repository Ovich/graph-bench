// The row pressed stays under the pointer: what is opened beside a list narrows it, its rows wrap and what stands over
// them goes, so without this the row would jump from under the hand that pressed it, and again when the side is closed.
// Closed by a key, the focus is on that row again.
import { type ReactNode, useLayoutEffect, useRef } from "react";

const rowIn = (list: HTMLElement | null, key: string | undefined) =>
	(key !== undefined &&
		list?.querySelector<HTMLElement>(`[data-open-key="${CSS.escape(key)}"]`)) ||
	undefined;

/** What scrolls the list; its rows carry `data-open-key`. */
export function Stays(props: {
	className: string;
	/** The key of the row opened. */
	opened: string | undefined;
	children: ReactNode;
}) {
	const list = useRef<HTMLDivElement>(null);
	const over = useRef<HTMLDivElement>(null);
	const under = useRef<HTMLDivElement>(null);
	const was = useRef(props.opened);
	const held = useRef<{ key: string; top: number; seen: boolean }>(undefined);
	if (was.current !== props.opened) {
		// read while the change is being drawn, before the rows move
		const key = props.opened ?? was.current;
		const row = rowIn(list.current, key)?.getBoundingClientRect();
		const box = list.current?.getBoundingClientRect();
		held.current =
			row && box && key !== undefined
				? {
						key,
						top: row.top,
						seen: row.bottom > box.top && row.top < box.bottom,
					}
				: undefined;
		was.current = props.opened;
	}
	useLayoutEffect(() => {
		const at = held.current;
		held.current = undefined;
		const scroller = list.current;
		const row = rowIn(scroller, at?.key);
		if (!at || !row || !scroller || !over.current || !under.current) return;
		over.current.style.height = under.current.style.height = "0px";
		const off = () => row.getBoundingClientRect().top - at.top;
		if (at.seen) {
			scroller.scrollTop += off();
			// at either end there is nothing to scroll: room is made
			if (off() < -0.5) over.current.style.height = `${-off()}px`;
			else if (off() > 0.5) {
				under.current.style.height = `${off()}px`;
				scroller.scrollTop += off();
			}
		}
		const box = scroller.getBoundingClientRect();
		const now = row.getBoundingClientRect();
		// docked under the list, the side may stand where the row was
		if (now.top < box.top || now.bottom > box.bottom)
			row.scrollIntoView({ block: "nearest" });
		if (was.current === undefined && document.activeElement === document.body)
			row.focus({ preventScroll: true });
	});
	return (
		<div className={props.className} ref={list}>
			<div ref={over} />
			{props.children}
			<div ref={under} />
		</div>
	);
}
