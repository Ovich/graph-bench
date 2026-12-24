// A channel's value before the run and after it, side by side (large-state US2 "before/after synced"; prototype
// #1108 `apBA`): one fold state for both sides and one scroll, through the page's one JSON viewer (D10).
import { useRef, useState } from "react";
import { JsonViewer } from "../../lib/json-viewer";

export function BeforeAfter(props: {
	before: unknown;
	after: unknown;
	path: string;
	turn: number;
}) {
	const [openPaths, setOpenPaths] = useState<ReadonlySet<string>>(
		() => new Set([props.path]),
	);
	const sides = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
	const toggle = (path: string, open: boolean) =>
		setOpenPaths((current) => {
			const next = new Set(current);
			if (open) next.add(path);
			else next.delete(path);
			return next;
		});
	const syncFrom = (from: number) => () => {
		const source = sides[from]?.current;
		const twin = sides[1 - from]?.current;
		if (source && twin && twin.scrollTop !== source.scrollTop)
			twin.scrollTop = source.scrollTop;
	};
	const column = (index: number, label: string, value: unknown) => (
		<div className="ch-bac" ref={sides[index]} onScroll={syncFrom(index)}>
			<div className="ch-bah">{label}</div>
			{value === undefined ? (
				<span className="ch-absent">(absent)</span>
			) : (
				<JsonViewer
					value={value}
					path={props.path}
					openPaths={openPaths}
					onToggle={toggle}
				/>
			)}
		</div>
	);
	return (
		<div className="ch-ba" data-testid="changes-before-after">
			{column(
				0,
				props.turn > 1
					? `before · run ${props.turn - 1} of its thread`
					: "before",
				props.before,
			)}
			{column(1, `after · run ${props.turn} of its thread`, props.after)}
		</div>
	);
}
