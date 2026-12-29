// The page's one JSON viewer (graph-bench-large-state#D10): the tree under its folding toolbar, one per instance:
// filter, expand all, collapse all, raw JSON, copy. Every interpreted JSON on the page is drawn by it.
import { useRef, useState } from "react";
import {
	asWritten,
	copyText,
	type Folds,
	FoldsContext,
	ValueNode,
} from "./json-tree";
import "./json-viewer.css";

/** Marks the rows of a tree that match `typed`, opening their containers; the rest dimmed. */
function filterTree(root: HTMLElement | null, typed: string) {
	if (!root) return;
	const wanted = typed.trim().toLowerCase();
	for (const row of root.querySelectorAll<HTMLElement>(".jv-row")) {
		row.classList.remove("jv-hit", "jv-dim");
		if (!wanted) continue;
		const path = row.dataset.path ?? row.parentElement?.dataset.path ?? "";
		const hit =
			row.textContent?.toLowerCase().includes(wanted) ||
			path.toLowerCase().includes(wanted);
		row.classList.add(hit ? "jv-hit" : "jv-dim");
		if (hit)
			for (let up = row.parentElement; up && up !== root; up = up.parentElement)
				if (up instanceof HTMLDetailsElement) up.open = true;
	}
}

/** Opens or closes every container under `root`. */
function foldTree(root: HTMLElement | null, open: boolean) {
	root?.querySelectorAll("details").forEach((details) => {
		details.open = open;
	});
}

export function JsonViewer(props: {
	value: unknown;
	path: string;
	openDepth?: number;
	openPaths?: ReadonlySet<string>;
	onToggle?: (path: string, open: boolean) => void;
	/** Paths that changed: marked, and shown without a press. */
	marks?: ReadonlyMap<string, "added" | "changed">;
	/** false: the tree alone, under a toolbar its host draws */
	toolbar?: boolean;
	/** Read whole: every container open, no long text folded, no height of its own. */
	whole?: boolean;
	/** No long text folded, all else as it stands. */
	uncut?: boolean;
	/** Words marked in it. */
	find?: string;
}) {
	const tree = useRef<HTMLDivElement>(null);
	const [raw, setRaw] = useState(false);
	const folds: Folds = {
		openDepth: props.whole ? Number.POSITIVE_INFINITY : (props.openDepth ?? 2),
		whole: props.whole,
		uncut: props.uncut,
		find: props.find,
		...(props.openPaths ? { openPaths: props.openPaths } : {}),
		...(props.onToggle ? { onToggle: props.onToggle } : {}),
		...(props.marks?.size ? { marks: props.marks } : {}),
	};
	return (
		<div
			className={props.whole ? "jv whole" : "jv"}
			data-testid="json-viewer"
			data-component="json-viewer"
		>
			{props.toolbar !== false && (
				<div className="jv-bar" data-component="json-toolbar">
					<input
						type="search"
						placeholder="filter keys and values"
						aria-label="filter keys and values"
						onInput={(event) =>
							filterTree(tree.current, event.currentTarget.value)
						}
					/>
					<button type="button" onClick={() => foldTree(tree.current, true)}>
						expand all
					</button>
					<button type="button" onClick={() => foldTree(tree.current, false)}>
						collapse all
					</button>
					<button type="button" aria-pressed={raw} onClick={() => setRaw(!raw)}>
						raw
					</button>
					<button
						type="button"
						onClick={() => copyText(asWritten(props.value))}
					>
						copy
					</button>
				</div>
			)}
			<div className="jv-tree" ref={tree}>
				{raw ? (
					<pre className="jv-json">{asWritten(props.value)}</pre>
				) : (
					<FoldsContext.Provider value={folds}>
						<ValueNode
							name={null}
							value={props.value}
							path={props.path}
							depth={0}
						/>
					</FoldsContext.Provider>
				)}
			</div>
		</div>
	);
}
