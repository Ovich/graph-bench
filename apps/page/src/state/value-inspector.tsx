// The generic value inspector (graph-bench-state#D11, prototype #1108 `pxNode`, `pxDiffRows`): a value drawn by its JSON
// type only, containers collapsible and open to depth 2, copy value and copy path; a diff by JSON path with the
// unchanged paths folded. It shows data and never interprets it.
import type { ReactNode } from "react";

type JsonType = "null" | "array" | "object" | "string" | "number" | "boolean";

const LONG_STRING = 160;
const BRIEF_STRING = 34;
const OPEN_DEPTH = 2;

export const jsonTypeOf = (value: unknown): JsonType =>
	value === null || value === undefined
		? "null"
		: Array.isArray(value)
			? "array"
			: (typeof value as JsonType);

export const childPath = (path: string, key: string | number) =>
	typeof key === "number" ? `${path}[${key}]` : path ? `${path}.${key}` : key;

const sameJson = (left: unknown, right: unknown) =>
	JSON.stringify(left) === JSON.stringify(right);

/** A devtools-style one-line summary, from the data alone. */
export function briefOf(value: unknown, depth = 0): string {
	const type = jsonTypeOf(value);
	if (type === "string") {
		const text = value as string;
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

function copy(text: string) {
	navigator.clipboard?.writeText(text).catch(() => undefined);
}

function CopyActions(props: { value: unknown; path: string }) {
	return (
		<span className="st-acts">
			<button
				type="button"
				title="copy value"
				onClick={(event) => {
					event.preventDefault();
					copy(JSON.stringify(props.value ?? null, null, 2));
				}}
			>
				copy
			</button>
			<button
				type="button"
				title="copy path"
				onClick={(event) => {
					event.preventDefault();
					copy(props.path);
				}}
			>
				path
			</button>
		</span>
	);
}

function KeyLabel(props: { name: string | number | null }) {
	if (props.name === null) return null;
	return (
		<>
			<span
				className={typeof props.name === "number" ? "st-key idx" : "st-key"}
			>
				{props.name}
			</span>
			<span className="st-colon">:</span>{" "}
		</>
	);
}

/** One value, by its JSON type. */
export function ValueNode(props: {
	name: string | number | null;
	value: unknown;
	path: string;
	depth: number;
}): ReactNode {
	const { name, value, path, depth } = props;
	const type = jsonTypeOf(value);
	if (type === "array" || type === "object") {
		const entries: [string | number, unknown][] =
			type === "array"
				? (value as unknown[]).map((item, index) => [index, item])
				: Object.entries(value as Record<string, unknown>);
		return (
			<details className="st-node" open={depth < OPEN_DEPTH} data-path={path}>
				<summary className="st-row">
					<KeyLabel name={name} />
					<span className="st-type">
						{type}
						{sizeOf(value)}
					</span>{" "}
					<span className="st-brief">{briefOf(value)}</span>
					<CopyActions value={value} path={path} />
				</summary>
				<div className="st-kids">
					{entries.map(([key, item]) => (
						<ValueNode
							key={key}
							name={key}
							value={item}
							path={childPath(path, key)}
							depth={depth + 1}
						/>
					))}
				</div>
			</details>
		);
	}
	return (
		<div className="st-row st-leaf" data-path={path}>
			<KeyLabel name={name} />
			<span className="st-type">
				{type}
				{type === "string" ? sizeOf(value) : ""}
			</span>{" "}
			{type === "string" ? (
				<StringValue text={value as string} />
			) : (
				<span className={`st-prim ${type}`}>{String(value ?? null)}</span>
			)}
			<CopyActions value={value} path={path} />
		</div>
	);
}

function StringValue(props: { text: string }) {
	if (props.text.length <= LONG_STRING)
		return <span className="st-str">"{props.text}"</span>;
	return (
		<details className="st-long">
			<summary>
				<span className="st-str">"{props.text.slice(0, LONG_STRING)}…"</span>{" "}
				<span className="st-more">show all</span>
			</summary>
			<span className="st-str">"{props.text}"</span>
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
export function diffByPath(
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

/** A channel's change drawn as its diff, the unchanged paths folded. */
export function ValueDiff(props: { old: unknown; now: unknown; path: string }) {
	const { rows, same } = diffByPath(props.old, props.now, props.path);
	return (
		<div className="st-tree">
			{rows.map((row) =>
				row.kind === "changed" ? (
					<div className="st-d chg" key={`~${row.path}`}>
						<span className="st-m">~</span>
						<span className="st-path">{row.path}</span>
						<div className="st-old">
							<ValueNode
								name={null}
								value={row.old}
								path={row.path}
								depth={2}
							/>
						</div>
						<span className="st-arrow">→</span>
						<div className="st-new">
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
						className={row.kind === "added" ? "st-d add" : "st-d del"}
						key={`${row.kind}${row.path}`}
					>
						<span className="st-m">{row.kind === "added" ? "+" : "−"}</span>
						<ValueNode
							name={row.name}
							value={row.value}
							path={row.path}
							depth={1}
						/>
					</div>
				),
			)}
			{same.length > 0 && (
				<details className="st-same">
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
	);
}
