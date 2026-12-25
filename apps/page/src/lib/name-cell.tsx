// A row's name and what it says beside it, on one line: where the room is short its parents give way first, then the
// name's end, a key's middle; each remark goes whole when it does not fit. The column's width is the list's, not
// the names': rows that come in never move it.
import type { CSSProperties, ReactNode } from "react";
import "./name-cell.css";

/** The end of a long key that always shows: it tells two keys apart more often than their beginning. */
const END = 16;
/** A letter of a name, and one of what is said beside it, in px: whether both fit is told from their lengths. */
const NAME_CHAR = 7.3;
const REASON_CHAR = 6.3;
/** One of a short reason, at its widest: the name leaves it no more room than it takes. */
const SHORT_CHAR = 6.8;

export function NameCell(props: {
	path: readonly string[];
	/** The parents every row shares, by their place: a narrow list drops them. */
	shared?: ReadonlySet<number>;
	/** Before the name, quiet: `tool`. */
	lead?: string;
	/** The name is a key of the store: a long one is cut in its middle. */
	isKey?: boolean;
	title?: string;
	/** Beside the name before all else: whole where it fits, else `short`, which the name makes room for. */
	reason?: { long: string; short: string };
	children?: ReactNode;
}) {
	const { path, shared, reason } = props;
	const name = path.at(-1) ?? "";
	const cut =
		props.isKey && name.length > END * 1.5 ? name.length - END : name.length;
	return (
		<span
			className={reason ? "namecell reasoned" : "namecell"}
			title={props.title ?? path.join(" › ")}
			style={
				reason &&
				({
					"--whole": `${path.join(" › ").length * NAME_CHAR + reason.long.length * REASON_CHAR + 24}px`,
					"--short": `${reason.short.length * SHORT_CHAR + 12}px`,
				} as CSSProperties)
			}
		>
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
			{reason && (
				<>
					<span className="remark long">{reason.long}</span>
					<span className="remark short" aria-hidden="true">
						{reason.short}
					</span>
				</>
			)}
			{props.children}
		</span>
	);
}
