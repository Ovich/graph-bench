// The page's one JSON tree (graph-bench-large-state#D10, prototype #1108 `pxNode`, `pxDiffRows`): a value drawn by its
// JSON type only, type tags, list items labelled by their id, empty members folded, JSON in strings opened, copy value
// and copy path; a diff by JSON path with the unchanged paths folded. It shows data and never interprets it.
import { createContext, type ReactNode, useContext } from "react";
import { MarkedText } from "../marked-text";
import { jsonInText } from "../read-json";
import { TextChange } from "../text-change";

type JsonType = "null" | "array" | "object" | "string" | "number" | "boolean";

const LONG_STRING = 160;
const BRIEF_STRING = 34;
const ID_LABEL_CHARS = 8;

/** How containers open: to a depth, or as the caller holds them (two trees folded in step). */
export interface Folds {
	openDepth: number;
	openPaths?: ReadonlySet<string>;
	onToggle?: (path: string, open: boolean) => void;
	/** Paths that changed: marked, and shown without a press. */
	marks?: ReadonlyMap<string, "added" | "changed">;
	/** Read for what it says: a long text whole, no type or length beside a value, no line for the outermost braces. */
	whole?: boolean;
	/** No long text folded behind "show all". */
	uncut?: boolean;
	/** Words marked in the keys and the values. */
	find?: string;
}

export const FoldsContext = createContext<Folds>({ openDepth: 2 });

const jsonTypeOf = (value: unknown): JsonType =>
	value === null || value === undefined
		? "null"
		: Array.isArray(value)
			? "array"
			: (typeof value as JsonType);

const childPath = (path: string, key: string | number) =>
	typeof key === "number" ? `${path}[${key}]` : path ? `${path}.${key}` : key;

const sameJson = (left: unknown, right: unknown) =>
	JSON.stringify(left) === JSON.stringify(right);

/** A devtools-style one-line summary, from the data alone. */
export function briefOf(value: unknown, depth = 0): string {
	const type = jsonTypeOf(value);
	if (type === "string") {
		const text = (value as string).replace(/\s+/g, " ");
		return `"${text.length > BRIEF_STRING ? `${text.slice(0, BRIEF_STRING)}…` : text}"`;
	}
	if (type !== "array" && type !== "object") return String(value ?? null);
	if (depth > 0)
		return type === "array" ? `Array(${(value as unknown[]).length})` : "{…}";
	if (type === "array") {
		const items = value as unknown[];
		return `[${items
			.slice(0, 3)
			.map((item) => briefOf(item, 1))
			.join(", ")}${items.length > 3 ? ", …" : ""}]`;
	}
	const entries = Object.entries(value as Record<string, unknown>);
	return `{${entries
		.slice(0, 3)
		.map(([key, item]) => `${key}: ${briefOf(item, 1)}`)
		.join(", ")}${entries.length > 3 ? ", …" : ""}}`;
}

function sizeOf(value: unknown): string {
	const type = jsonTypeOf(value);
	if (type === "array") return ` ${(value as unknown[]).length}`;
	if (type === "object") return ` ${Object.keys(value as object).length} keys`;
	if (type === "string") return ` ${(value as string).length}`;
	return "";
}

const isEmpty = (value: unknown) =>
	value === "" ||
	(Array.isArray(value) && value.length === 0) ||
	(jsonTypeOf(value) === "object" && Object.keys(value as object).length === 0);

const emptyText = (value: unknown) =>
	Array.isArray(value) ? "[]" : value === "" ? '""' : "{}";

/** A value as its raw and its copy give it: a text as it was, anything else as its JSON. */
export const asWritten = (value: unknown): string =>
	typeof value === "string" ? value : JSON.stringify(value ?? null, null, 2);

/** Whether the browser let it be copied. */
export async function copyText(text: string): Promise<boolean> {
	if (!navigator.clipboard) return false;
	return navigator.clipboard.writeText(text).then(
		() => true,
		() => false,
	);
}

function CopyActions(props: { value: unknown; path: string }) {
	return (
		<span className="jv-acts">
			<button
				type="button"
				title="copy value"
				onClick={(event) => {
					event.preventDefault();
					copyText(asWritten(props.value));
				}}
			>
				copy
			</button>
			<button
				type="button"
				title="copy path"
				onClick={(event) => {
					event.preventDefault();
					copyText(props.path);
				}}
			>
				path
			</button>
		</span>
	);
}

/** A list item's label: its index, and its id when it has one (`[3 id=r14]`). */
function labelOf(name: string | number, value: unknown): string {
	if (typeof name !== "number") return name;
	const id =
		jsonTypeOf(value) === "object"
			? (value as Record<string, unknown>).id
			: undefined;
	return id === undefined || id === null
		? String(name)
		: `[${name} id=${String(id).slice(0, ID_LABEL_CHARS)}]`;
}

function KeyLabel(props: { name: string | number | null; value: unknown }) {
	const { find } = useContext(FoldsContext);
	if (props.name === null) return null;
	return (
		<>
			<span
				className={typeof props.name === "number" ? "jv-key idx" : "jv-key"}
			>
				<MarkedText text={labelOf(props.name, props.value)} find={find} />
			</span>
			<span className="jv-colon">:</span>{" "}
		</>
	);
}

const markOf = (marks: Folds["marks"], path: string) => {
	const mark = marks?.get(path);
	return mark ? ` jv-mark ${mark}` : "";
};
const holdsMark = (marks: Folds["marks"], path: string) =>
	marks !== undefined &&
	[...marks.keys()].some(
		(each) => each.startsWith(`${path}.`) || each.startsWith(`${path}[`),
	);

/** One value, by its JSON type. */
export function ValueNode(props: {
	name: string | number | null;
	value: unknown;
	path: string;
	depth: number;
}): ReactNode {
	const { name, value, path, depth } = props;
	const folds = useContext(FoldsContext);
	const type = jsonTypeOf(value);
	if ((type === "array" || type === "object") && !isEmpty(value)) {
		const entries: [string | number, unknown][] =
			type === "array"
				? (value as unknown[]).map((item, index) => [index, item])
				: Object.entries(value as Record<string, unknown>);
		const empty =
			type === "object" ? entries.filter(([, v]) => isEmpty(v)) : [];
		const full =
			type === "object" ? entries.filter(([, v]) => !isEmpty(v)) : entries;
		const kids = (
			<>
				{full.map(([key, item]) => (
					<ValueNode
						key={key}
						name={key}
						value={item}
						path={childPath(path, key)}
						depth={depth + 1}
					/>
				))}
				{empty.length > 0 && (
					<div className="jv-empty">
						{empty.length} empty:{" "}
						{empty.map(([key, v]) => `${key} ${emptyText(v)}`).join(", ")}
					</div>
				)}
			</>
		);
		if (folds.whole && name === null) return kids;
		const open = folds.openPaths
			? folds.openPaths.has(path)
			: depth < folds.openDepth || holdsMark(folds.marks, path);
		return (
			<details
				className="jv-node"
				open={open}
				data-path={path}
				onToggle={(event) => {
					const now = event.currentTarget.open;
					if (now !== open) folds.onToggle?.(path, now);
				}}
			>
				<summary className={`jv-row${markOf(folds.marks, path)}`}>
					<KeyLabel name={name} value={value} />
					{folds.whole ? (
						<span className="jv-type">
							{type === "array" ? `[${entries.length}]` : `{${entries.length}}`}
						</span>
					) : (
						<>
							<span className="jv-type">
								{type}
								{sizeOf(value)}
							</span>{" "}
							<span className="jv-brief">{briefOf(value)}</span>
						</>
					)}
					<CopyActions value={value} path={path} />
				</summary>
				<div className="jv-kids">{kids}</div>
			</details>
		);
	}
	return (
		<div
			className={`jv-row jv-leaf${markOf(folds.marks, path)}`}
			data-path={path}
		>
			<KeyLabel name={name} value={value} />
			{!folds.whole && (
				<>
					<span className="jv-type">
						{type}
						{type === "string" ? sizeOf(value) : ""}
					</span>{" "}
				</>
			)}
			{type === "string" ? (
				<StringValue text={value as string} path={path} depth={depth} />
			) : (
				<span className={`jv-prim ${type}`}>
					{isEmpty(value) ? (
						emptyText(value)
					) : (
						<MarkedText text={String(value ?? null)} find={folds.find} />
					)}
				</span>
			)}
			<CopyActions value={value} path={path} />
		</div>
	);
}

/** A string: JSON in it opened in the tree (graph-bench-large-state#D17), a long one folded behind "show all" unless read whole. */
function StringValue(props: { text: string; path: string; depth: number }) {
	const { whole, uncut, find } = useContext(FoldsContext);
	const found = jsonInText(props.text);
	if (found)
		return (
			<span className="jv-found">
				{found.prefix && <span className="jv-str">"{found.prefix}"</span>}
				{!whole && <span className="jv-tag">json in text</span>}
				<ValueNode
					name={null}
					value={found.value}
					path={props.path}
					depth={props.depth + 1}
				/>
			</span>
		);
	if (whole || uncut || props.text.length <= LONG_STRING)
		return (
			<span
				className={props.text.length > LONG_STRING ? "jv-str long" : "jv-str"}
			>
				"<MarkedText text={props.text} find={find} />"
			</span>
		);
	return (
		<details className="jv-long">
			<summary>
				<span className="jv-str">"{props.text.slice(0, LONG_STRING)}…"</span>{" "}
				<span className="jv-more">show all</span>
			</summary>
			<span className="jv-str">"{props.text}"</span>
		</details>
	);
}

type DiffRow =
	| {
			kind: "added" | "removed";
			name: string | number | null;
			value: unknown;
			path: string;
	  }
	| { kind: "changed"; old: unknown; now: unknown; path: string };

type Unchanged = { name: string | number; value: unknown; path: string };

/** The diff of one value by JSON path: added, removed, changed; the unchanged siblings apart, to be folded. */
function diffByPath(
	old: unknown,
	now: unknown,
	path: string,
): { rows: DiffRow[]; same: Unchanged[] } {
	if (old === undefined)
		return {
			rows: [{ kind: "added", name: null, value: now, path }],
			same: [],
		};
	if (now === undefined)
		return {
			rows: [{ kind: "removed", name: null, value: old, path }],
			same: [],
		};
	const oldType = jsonTypeOf(old);
	if (
		oldType !== jsonTypeOf(now) ||
		(oldType !== "array" && oldType !== "object")
	)
		return sameJson(old, now)
			? { rows: [], same: [] }
			: { rows: [{ kind: "changed", old, now, path }], same: [] };
	const before = old as Record<string | number, unknown>;
	const after = now as Record<string | number, unknown>;
	const keys: (string | number)[] =
		oldType === "array"
			? [
					...Array(
						Math.max((old as unknown[]).length, (now as unknown[]).length),
					).keys(),
				]
			: [...new Set([...Object.keys(before), ...Object.keys(after)])];
	const out: { rows: DiffRow[]; same: Unchanged[] } = { rows: [], same: [] };
	for (const key of keys) {
		const at = childPath(path, key);
		const left = before[key];
		const right = after[key];
		if (left !== undefined && right !== undefined && sameJson(left, right))
			out.same.push({ name: key, value: right, path: at });
		else if (left === undefined)
			out.rows.push({ kind: "added", name: key, value: right, path: at });
		else if (right === undefined)
			out.rows.push({ kind: "removed", name: key, value: left, path: at });
		else {
			const inner = diffByPath(left, right, at);
			out.rows.push(...inner.rows);
			out.same.push(...inner.same);
		}
	}
	return out;
}

/** Read for what changed: no types, no lengths, no text cut. */
const DIFF_FOLDS: Folds = { openDepth: 2, whole: true };

/** A value's change drawn as its diff by JSON path, diff marks `+ − ~`, a text's changed words marked in it, the unchanged paths folded. */
export function ValueDiff(props: { old: unknown; now: unknown; path: string }) {
	const { rows, same } = diffByPath(props.old, props.now, props.path);
	return (
		<FoldsContext.Provider value={DIFF_FOLDS}>
			<div className="jv jv-tree" data-testid="value-diff">
				{rows.map((row) =>
					row.kind === "changed" &&
					typeof row.old === "string" &&
					typeof row.now === "string" ? (
						<div className="jv-d txt" key={`~${row.path}`}>
							<span className="jv-m">~</span>
							<span className="jv-path">{row.path}</span>
							<TextChange old={row.old} now={row.now} />
						</div>
					) : row.kind === "changed" ? (
						<div className="jv-d chg" key={`~${row.path}`}>
							<span className="jv-m">~</span>
							<span className="jv-path">{row.path}</span>
							<div className="jv-old">
								<ValueNode
									name={null}
									value={row.old}
									path={row.path}
									depth={2}
								/>
							</div>
							<span className="jv-arrow">→</span>
							<div className="jv-new">
								<ValueNode
									name={null}
									value={row.now}
									path={row.path}
									depth={2}
								/>
							</div>
						</div>
					) : (
						<div
							className={row.kind === "added" ? "jv-d add" : "jv-d del"}
							key={`${row.kind}${row.path}`}
						>
							<span className="jv-m">{row.kind === "added" ? "+" : "−"}</span>
							<ValueNode
								name={row.path || row.name}
								value={row.value}
								path={row.path}
								depth={1}
							/>
						</div>
					),
				)}
				{same.length > 0 && (
					<details className="jv-same">
						<summary>{same.length} unchanged</summary>
						{same.map((each) => (
							<ValueNode
								key={each.path}
								name={each.name}
								value={each.value}
								path={each.path}
								depth={2}
							/>
						))}
					</details>
				)}
			</div>
		</FoldsContext.Provider>
	);
}
