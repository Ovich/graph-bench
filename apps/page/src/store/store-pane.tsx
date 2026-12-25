// An item opened from the Store page: what the run changed of it against the seed, its value at the end, and every
// operation on it, each with the model calls its node made at its step.
import {
	type CallRow,
	itemAddressOf,
	type StoreOp,
} from "@graph-bench/contracts";
import { CallNumbers } from "../calls";
import { countOf } from "../lib/amount-words";
import { copyText, JsonViewer, ValueDiff } from "../lib/json-viewer";
import { OutsideRemark } from "./address-cell";
import {
	foundWords,
	namespaceWords,
	SEARCHED_OUTSIDE_WORDS,
	type StoreRow,
} from "./store-rows";
import { isSame } from "./value-change";

export function StorePane(props: {
	row: StoreRow;
	/** The operation it was opened at, in the order the run made them. */
	at?: number;
	callsOf: (op: StoreOp) => CallRow[];
	onOpenCall: (number: string) => void;
	pickedCall?: string;
}) {
	const { row } = props;
	const changed =
		row.key !== undefined &&
		(row.had !== row.has || !isSame(row.before, row.after));
	return (
		<div
			className="chanpane store-pane"
			data-testid="store-item"
			data-component="store-item"
		>
			{row.outside.size > 0 && (
				<p className="store-outside" data-testid="store-outside">
					<OutsideRemark /> searched outside the seed: {SEARCHED_OUTSIDE_WORDS}
				</p>
			)}
			{row.search && (
				<section>
					<h4>
						Searched{" "}
						<small>
							{namespaceWords(row.namespace)}
							{row.search.query && ` for "${row.search.query}"`}
						</small>
					</h4>
					<p>{foundWords({ op: "search", found: row.search.found })}</p>
				</section>
			)}
			{changed && row.key !== undefined && (
				<section data-component="store-change">
					<h4 title="its end against the seed">Changed by this run</h4>
					<ValueDiff
						old={row.had ? row.before : undefined}
						now={row.has ? row.after : undefined}
						path={row.key}
					/>
				</section>
			)}
			{row.key !== undefined && (
				<section>
					<h4>
						Value at the end
						<button
							type="button"
							className="dt-chip"
							title={`copy ${itemAddressOf(row.namespace, row.key)} (c)`}
							onClick={() =>
								copyText(itemAddressOf(row.namespace, row.key ?? ""))
							}
						>
							copy address
						</button>
					</h4>
					{row.has ? (
						<JsonViewer
							key={row.open}
							value={row.after}
							path={row.key}
							openDepth={1}
						/>
					) : (
						<p className="f">
							{row.kind === "removed"
								? "removed"
								: row.ops.some((op) => (op.found ?? 0) > 0)
									? "not in the seed"
									: "nothing"}
						</p>
					)}
				</section>
			)}
			<Operations {...props} />
		</div>
	);
}

/** Every operation on the item, in order: its number, step, what it did, its node and the model calls of that node then. */
function Operations(props: {
	row: StoreRow;
	at?: number;
	callsOf: (op: StoreOp) => CallRow[];
	onOpenCall: (number: string) => void;
	pickedCall?: string;
}) {
	const { ops } = props.row;
	return (
		<section data-component="store-item-ops">
			<h4>{countOf(ops.length, "operation")}</h4>
			<div className="store-oplist">
				{ops.map((op) => (
					<div
						key={op.seq}
						className={op.seq === props.at ? "store-op here" : "store-op"}
						data-testid="store-op"
					>
						<span className="f" title="its place among the run's operations">
							#{op.seq}
						</span>
						<span className="f">step {op.step}</span>
						<code>{op.op}</code>
						<span className={op.miss ? "found miss" : "found"}>
							{op.miss && <em className="remark warn">miss</em>}
							{props.row.outside.has(op.seq) && <OutsideRemark />}
							{op.op === "get" || op.op === "search" ? foundWords(op) : ""}
						</span>
						<code className="store-node">{op.node}</code>
						<span>
							<CallNumbers
								calls={props.callsOf(op)}
								picked={props.pickedCall}
								most={2}
								onOpen={props.onOpenCall}
							/>
						</span>
					</div>
				))}
			</div>
		</section>
	);
}
