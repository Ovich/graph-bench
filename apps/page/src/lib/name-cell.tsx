// A row's name and what it says beside it, on one line and never cut: the last part of the name always shows, its
// parents when every row of the list has room for them, and each remark goes whole when it does not fit. The column
// asks for the width of its longest name and takes what its remarks need from the lane beside it.
import { type CSSProperties, type ReactNode, useMemo } from "react";
import "./name-cell.css";

/** One character of the 12 px mono, and of the 12 px sans on average. */
const MONO = 7.25;
const SANS = 6.3;
/** The column's share of the list, remarks included: the lanes have the rest. */
const SHARE_WIDE = 0.3;
const SHARE_NARROW = 0.37;
const NARROW = 700;

export interface NameColumn {
	parents: boolean;
	style: CSSProperties;
}

export function useNameColumn(
	names: string[][],
	remarks: string[],
	listWidth: number,
	/** Words that stay on the row whatever its width: the column is never under them. */
	kept: string[] = [],
	/** Two rows may differ by their parents alone: these always show. */
	withParents = false,
): NameColumn {
	const whole = useMemo(
		() => Math.max(4, ...names.map((path) => path.join(" › ").length)),
		[names],
	);
	const last = useMemo(
		() => Math.max(4, ...names.map((path) => (path.at(-1) ?? "").length)),
		[names],
	);
	const remark = useMemo(
		() => Math.max(0, ...remarks.map((words) => words.length)),
		[remarks],
	);
	const must = useMemo(
		() => Math.max(0, ...kept.map((words) => words.length)),
		[kept],
	);
	const parents =
		withParents || whole * MONO <= Math.max(112, listWidth * 0.22);
	const name =
		Math.ceil((parents ? whole : last) * MONO) +
		4 +
		(must ? Math.ceil(must * SANS) + 14 : 0);
	const share = listWidth < NARROW ? SHARE_NARROW : SHARE_WIDE;
	const most = Math.max(
		name,
		Math.min(
			listWidth * share,
			name + (remark ? (remark - must) * SANS + 24 : 0),
		),
	);
	return {
		parents,
		style: {
			"--name": `minmax(${name}px, ${Math.ceil(most)}px)`,
		} as CSSProperties,
	};
}

export function NameCell(props: {
	path: string[];
	parents: boolean;
	/** Before the name, quiet: `tool`. */
	lead?: string;
	title?: string;
	children?: ReactNode;
}) {
	const { path } = props;
	return (
		<span className="namecell" title={props.title}>
			<code>
				{props.lead && <i>{props.lead} </i>}
				{props.parents && path.length > 1 && (
					<i>{path.slice(0, -1).join(" › ")} › </i>
				)}
				{path.at(-1)}
			</code>
			{props.children}
		</span>
	);
}
