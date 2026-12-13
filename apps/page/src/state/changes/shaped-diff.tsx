// A change drawn in the shape its values call for (graph-bench-large-state#D2, US2; prototype #1108 `apDiff`):
// appended items, a keyed table, a sentence-level text diff (marks, never strikethrough), changed keys, `old → new`.
// Every value through the page's one JSON viewer (D10).
import type { DiffShape } from "@graph-bench/contracts";
import { useState } from "react";
import { JsonViewer } from "../../lib/json-viewer";
import "./changes.css";

/** large-state US5: a long table pages by this many rows. */
const TABLE_ROWS = 20;
const MARK = { added: "+", removed: "−", changed: "~", same: " " } as const;

function ValueCell(props: { value: unknown; path: string }) {
	return typeof props.value === "object" && props.value !== null ? (
		<JsonViewer
			value={props.value}
			path={props.path}
			openDepth={0}
			toolbar={false}
		/>
	) : (
		<code className="ch-scalar">
			{JSON.stringify(props.value) ?? "(absent)"}
		</code>
	);
}

const isPlain = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const AROUND = 34;
/** Word pairs past which two texts are compared by their ends alone. */
const WORD_PAIRS_MAX = 160_000;

type Piece = { how: "same" | "gone" | "came"; text: string };

/** The words kept, gone and new between two texts, in reading order, by their longest common run. */
function wordDiff(old: string, now: string): Piece[] {
	const left = old.split(/(?<=\s)/);
	const right = now.split(/(?<=\s)/);
	if (left.length * right.length > WORD_PAIRS_MAX)
		return [
			{ how: "gone", text: old },
			{ how: "came", text: now },
		];
	const width = right.length + 1;
	const common = new Uint16Array((left.length + 1) * width);
	const at = (i: number, j: number) => common[i * width + j] ?? 0;
	for (let i = left.length - 1; i >= 0; i--)
		for (let j = right.length - 1; j >= 0; j--)
			common[i * width + j] =
				left[i] === right[j]
					? at(i + 1, j + 1) + 1
					: Math.max(at(i + 1, j), at(i, j + 1));
	const pieces: Piece[] = [];
	const add = (how: Piece["how"], text = "") => {
		const last = pieces.at(-1);
		if (last?.how === how) last.text += text;
		else pieces.push({ how, text });
	};
	let i = 0;
	let j = 0;
	while (i < left.length || j < right.length) {
		if (i < left.length && j < right.length && left[i] === right[j]) {
			add("same", left[i++]);
			j++;
		} else if (
			i < left.length &&
			(j >= right.length || at(i + 1, j) >= at(i, j + 1))
		)
			add("gone", left[i++]);
		else add("came", right[j++]);
	}
	return pieces;
}

/** A text's old and new in one line of reading; long stretches they share are cut. */
function TextChange(props: { old: string; now: string }) {
	const pieces = wordDiff(props.old, props.now);
	const cut = (text: string, index: number) => {
		if (text.length <= AROUND * 2) return text;
		const head = index === 0 ? "" : text.slice(0, AROUND);
		const tail = index === pieces.length - 1 ? "" : text.slice(-AROUND);
		return `${head}…${tail}`;
	};
	return (
		<span className="ch-textchange">
			{pieces.map((piece, index) =>
				piece.how === "same" ? (
					// biome-ignore lint/suspicious/noArrayIndexKey: pieces are positional
					<span key={index}>{cut(piece.text, index)}</span>
				) : piece.how === "gone" ? (
					// biome-ignore lint/suspicious/noArrayIndexKey: pieces are positional
					<del key={index}>{piece.text}</del>
				) : (
					// biome-ignore lint/suspicious/noArrayIndexKey: pieces are positional
					<ins key={index}>{piece.text}</ins>
				),
			)}
		</span>
	);
}

/** An item changed: each field that differs, its old and its new value. */
function ItemChange(props: { old: unknown; now: unknown; path: string }) {
	const { old, now, path } = props;
	if (typeof old === "string" && typeof now === "string")
		return <TextChange old={old} now={now} />;
	if (!isPlain(old) || !isPlain(now))
		return (
			<div className="ch-was">
				<ValueCell value={old} path={path} />
				<span className="ch-arrow">→</span>
				<ValueCell value={now} path={path} />
			</div>
		);
	const keys = [...new Set([...Object.keys(old), ...Object.keys(now)])].filter(
		(key) => JSON.stringify(old[key]) !== JSON.stringify(now[key]),
	);
	return (
		<>
			{keys.map((key) => (
				<div className="ch-field" key={key}>
					<code className="ch-key">{key}</code>
					<ItemChange old={old[key]} now={now[key]} path={`${path}.${key}`} />
				</div>
			))}
		</>
	);
}

export function ShapedDiff(props: { shape: DiffShape; path: string }) {
	const { shape, path } = props;
	const [page, setPage] = useState(0);
	switch (shape.shape) {
		case "appended":
			return (
				<div className="ch-diff" data-testid="changes-appended">
					{shape.items.map((item, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: appended items have no identity but their place
						<div className="ch-add" key={index}>
							<span className="ch-mark add">+</span>
							<ValueCell value={item} path={`${path}[+${index}]`} />
						</div>
					))}
				</div>
			);
		case "keyed": {
			const shown = shape.rows.slice(
				page * TABLE_ROWS,
				(page + 1) * TABLE_ROWS,
			);
			const pages = Math.ceil(shape.rows.length / TABLE_ROWS);
			return (
				<div className="ch-diff" data-testid="changes-keyed">
					<table className="ch-table">
						<thead>
							<tr>
								<th>{shape.keyedBy ?? ""}</th>
								<th>change</th>
								<th>item</th>
							</tr>
						</thead>
						<tbody>
							{shown.map((row, index) => (
								<tr
									className={row.how}
									key={row.key ?? `value-${page}-${index}`}
								>
									<td>
										<code>{row.key ?? ""}</code>
									</td>
									<td className={`ch-how ${row.how}`}>
										{MARK[row.how]} {row.how}
									</td>
									<td>
										{row.how === "changed" ? (
											<ItemChange
												old={row.old}
												now={row.new}
												path={`${path}${row.key ?? ""}`}
											/>
										) : (
											<ValueCell
												value={row.how === "removed" ? row.old : row.new}
												path={`${path}${row.key ?? ""}`}
											/>
										)}
									</td>
								</tr>
							))}
						</tbody>
					</table>
					{pages > 1 && (
						<button
							type="button"
							className="ch-page"
							onClick={() => setPage((page + 1) % pages)}
						>
							rows {page * TABLE_ROWS + 1}–
							{Math.min(shape.rows.length, (page + 1) * TABLE_ROWS)} of{" "}
							{shape.rows.length} · next
						</button>
					)}
				</div>
			);
		}
		case "text":
			return (
				<div className="ch-diff ch-text" data-testid="changes-text">
					{shape.segments.map((segment, index) =>
						segment.how === "same" ? (
							// biome-ignore lint/suspicious/noArrayIndexKey: segments are positional
							<span className="ch-same" key={index}>
								{segment.text.length > 240
									? `… ${segment.text.length} unchanged characters …`
									: segment.text}
							</span>
						) : (
							// biome-ignore lint/suspicious/noArrayIndexKey: segments are positional
							<mark className={`ch-seg ${segment.how}`} key={index}>
								<span className="ch-mark">{MARK[segment.how]}</span>
								{segment.text}
							</mark>
						),
					)}
				</div>
			);
		case "keys":
			return (
				<div className="ch-diff" data-testid="changes-keys">
					{shape.keys.map((each) => (
						<div className={`ch-kv ${each.how}`} key={each.key}>
							<code className="ch-key">
								{MARK[each.how]}
								{each.key}
							</code>
							{each.how !== "added" && (
								<ValueCell value={each.old} path={`${path}.${each.key}`} />
							)}
							{each.how === "changed" && <span className="ch-arrow">→</span>}
							{each.how !== "removed" && (
								<ValueCell value={each.new} path={`${path}.${each.key}`} />
							)}
						</div>
					))}
				</div>
			);
		case "scalar":
			return (
				<div className="ch-diff ch-kv changed" data-testid="changes-scalar">
					<ValueCell value={shape.old} path={path} />
					<span className="ch-arrow">→</span>
					<ValueCell value={shape.new} path={path} />
				</div>
			);
	}
}
