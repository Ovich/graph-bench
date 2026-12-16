// A list that scrolls on its own beside what is opened from it. What stands over it is as high with the side open as
// without, so a row pressed stays under the pointer by itself; here the rest: opened by an address its row is brought into
// view, once; closed by a key, the focus is on it again; and
// rows that come while it is open never move it.
import { type ReactNode, useLayoutEffect, useRef } from "react";

export function Stays(props: {
	className: string;
	/** The `data-open-key` of the row opened. */
	opened: string | undefined;
	/** What stands over the rows is drawn: nothing more will push them down. */
	settled: boolean;
	children: ReactNode;
}) {
	const { opened, settled } = props;
	const list = useRef<HTMLDivElement>(null);
	const met = useRef<string>(undefined);
	/** Opened from here: what is seen of the row, if only a part, stays as it was pressed. */
	const pressed = useRef(false);
	/** Where the row opened stood among the rows, as they were last drawn. */
	const stood = useRef<{ key: string; at: number }>(undefined);
	// rows that come over it, while it is open, move what is over it and not it
	useLayoutEffect(() => {
		const row = opened
			? list.current?.querySelector<HTMLElement>(
					`[data-open-key="${CSS.escape(opened)}"]`,
				)
			: undefined;
		const was = stood.current;
		stood.current =
			row && opened ? { key: opened, at: row.offsetTop } : undefined;
		// what is pressed here, a line that unfolds, stays itself where it is
		if (row && list.current && was?.key === opened && was && !pressed.current)
			list.current.scrollTop += row.offsetTop - was.at;
	});
	useLayoutEffect(() => {
		if (!settled || opened === met.current) {
			pressed.current = false;
			return;
		}
		const key = opened ?? met.current;
		const row = list.current?.querySelector<HTMLElement>(
			`[data-open-key="${CSS.escape(key ?? "")}"]`,
		);
		// its line may come later than the address does
		if (!row && opened) return;
		met.current = opened;
		const byPress = pressed.current;
		pressed.current = false;
		const box = list.current?.getBoundingClientRect();
		const at = row?.getBoundingClientRect();
		const part = byPress || !opened ? (at?.height ?? 0) : 0;
		if (
			row &&
			box &&
			at &&
			(at.top < box.top - part || at.bottom > box.bottom + part)
		)
			row.scrollIntoView({ block: opened ? "center" : "nearest" });
		if (!opened && document.activeElement === document.body)
			row?.focus({ preventScroll: true });
	});
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the rows have the press; this only notes that it came from here.
		<div
			className={props.className}
			ref={list}
			onClickCapture={() => {
				pressed.current = true;
			}}
			onKeyDownCapture={(event) => {
				if (event.key === "Enter") pressed.current = true;
			}}
		>
			{props.children}
		</div>
	);
}
