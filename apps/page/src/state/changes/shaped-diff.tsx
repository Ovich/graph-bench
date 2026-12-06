// A change drawn in the shape its values call for (graph-bench-large-state#D2, US2; prototype #1108 `apDiff`):
// appended items, a keyed table, a sentence-level text diff (marks, never strikethrough), changed keys, `old → new`.
// Every value through the page's one JSON viewer (D10).
import type { DiffShape } from "@graph-bench/contracts";
import { useState } from "react";
import { JsonViewer } from "../../lib/json-viewer";

/** large-state US5: a long table pages by this many rows. */
const TABLE_ROWS = 20;
const MARK = { added: "+", removed: "−", changed: "~", same: " " } as const;

function ValueCell(props: { value: unknown; path: string }) {
	return typeof props.value === "object" && props.value !== null ? (
		<JsonViewer value={props.value} path={props.path} openDepth={0} />
	) : (
		<code className="ch-scalar">
			{JSON.stringify(props.value) ?? "(absent)"}
		</code>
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
								<th>{shape.keyedBy ?? "match"}</th>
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
										<code>{row.key ?? "by value"}</code>
									</td>
									<td className={`ch-how ${row.how}`}>
										{MARK[row.how]} {row.how}
									</td>
									<td>
										{row.how === "changed" ? (
											<div className="ch-was">
												<ValueCell
													value={row.old}
													path={`${path}${row.key ?? ""}`}
												/>
												<span className="ch-arrow">→</span>
												<ValueCell
													value={row.new}
													path={`${path}${row.key ?? ""}`}
												/>
											</div>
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
