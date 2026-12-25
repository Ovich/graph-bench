// A row's name and what it says beside it, on one line: where the room is short its parents give way first, then the
// middle of the name, never its end; each remark goes whole when it does not fit. The column's width is the list's, not
// the names': rows that come in never move it.
import type { ReactNode } from "react";
import "./name-cell.css";

/** The end of a long name that always shows: it tells two names apart more often than their beginning. */
const END = 16;

export function NameCell(props: {
	path: readonly string[];
	/** The parents every row shares, by their place: a narrow list drops them. */
	shared?: ReadonlySet<number>;
	/** Before the name, quiet: `tool`. */
	lead?: string;
	title?: string;
	children?: ReactNode;
}) {
	const { path, shared } = props;
	const name = path.at(-1) ?? "";
	const cut = name.length > END * 1.5 ? name.length - END : name.length;
	return (
		<span className="namecell" title={props.title ?? path.join(" › ")}>
			<code>
				{props.lead && <i>{props.lead} </i>}
				{path.length > 1 && (
					<i className="name-over">
						{path.slice(0, -1).map((parent, at) => (
							<span
								// biome-ignore lint/suspicious/noArrayIndexKey: a parent is known by its place
								key={at}
								className={at > 0 && shared?.has(at) ? "shared" : undefined}
							>
								{parent} ›{" "}
							</span>
						))}
					</i>
				)}
				<span className="name-start">{name.slice(0, cut)}</span>
				{cut < name.length && <span>{name.slice(cut)}</span>}
			</code>
			{props.children}
		</span>
	);
}
