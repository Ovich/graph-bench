// A pair's store as one diff (prototype live-story, T50), read on demand: the version's store against the original's, item by
// item, each a diff of its JSON; what both left alike and what neither changed folded, counted. While the version is not
// replayed, what the original changed against the seed.
import { isSame, type StoreView } from "@graph-bench/contracts";
import { useState } from "react";
import { countOf } from "../lib/amount-words";
import { ValueDiff } from "../lib/json-viewer";
import {
	type OutsideRead,
	outsideReadsOf,
	type PairRow,
	type PairSide,
	pairRowsOf,
	withoutIds,
} from "./pair-rows";
import { SEARCHED_OUTSIDE_WORDS } from "./store-rows";
import "./store-diff.css";

const endOf = (side: PairSide) => (side.has ? side.value : undefined);

/** What a row is a diff of: the original's end and the version's; before its replay, the seed and the original's end. */
const endsOf = ({ seed, a, b }: PairRow) =>
	b
		? { old: endOf(a), now: endOf(b) }
		: { old: seed.had ? seed.value : undefined, now: endOf(a) };

const changedOf = (rows: PairRow[]) =>
	rows.filter((row) => {
		const { old, now } = endsOf(row);
		return !isSame(old, now);
	});

/** What the closed fold says of it: `1 item differs`. */
export function storeFactOf(a: StoreView, b?: StoreView): string {
	const n = changedOf(pairRowsOf(a, b)).length;
	if (!b) return `${countOf(n, "item")} changed, not replayed yet`;
	return n
		? `${countOf(n, "item")} ${n === 1 ? "differs" : "differ"}`
		: "nothing differs";
}

function Item({ row }: { row: PairRow }) {
	const { key, keyOfB, namespace } = row;
	return (
		<div className="sd-item" data-testid="pair-store-row">
			<div className="sd-key">
				<span
					title={
						keyOfB &&
						`one item: each run wrote it under an id of its own, ${key} and ${keyOfB}`
					}
				>
					{keyOfB ? withoutIds(key) : key}
				</span>
				<span className="sd-ns">{namespace.join(" · ")}</span>
			</div>
			<ValueDiff {...endsOf(row)} path="" />
		</div>
	);
}

/** The items folded under what became of them: `1 item neither changed`. */
function Folded(props: { rows: PairRow[]; became: string; testId: string }) {
	const [isOpen, setOpen] = useState(false);
	if (!props.rows.length) return null;
	return (
		<div className="sd-fold">
			<button
				type="button"
				aria-expanded={isOpen}
				data-testid={props.testId}
				onClick={() => setOpen(!isOpen)}
			>
				{countOf(props.rows.length, "item")} {props.became} {isOpen ? "▾" : "▸"}
			</button>
			{isOpen && (
				<p className="sd-names">
					{props.rows
						.map((row) => [...row.namespace, row.key].join(" › "))
						.join(", ")}
				</p>
			)}
		</div>
	);
}

/** Each side's reads outside the seed, as `show <pair> --store` lists them: a search apart, a miss (T128, V2-9). */
function OutsideReads(props: {
	reads: OutsideRead[];
	labels: readonly [string, string];
}) {
	if (!props.reads.length) return null;
	return (
		<ul className="sd-outside" data-testid="pair-store-outside">
			{props.reads.map(({ side, kind, read }) => (
				<li
					key={`${side}${read.seq}`}
					title={
						kind === "miss"
							? "read outside the seed: on replay, nothing is there to find"
							: SEARCHED_OUTSIDE_WORDS
					}
				>
					<b>{props.labels[side === "a" ? 0 : 1]}</b> · {kind} ·{" "}
					<code>
						{read.node}@{read.step} {read.op} {JSON.stringify(read.namespace)}
						{read.op === "get" ? ` ${JSON.stringify(read.key)}` : ""}
					</code>
				</li>
			))}
		</ul>
	);
}

export function StoreDiff(props: {
	/** The original's store; the version's, once it is replayed. */
	a: StoreView;
	b?: StoreView;
	labels: readonly [string, string];
}) {
	const { a, b, labels } = props;
	const rows = pairRowsOf(a, b);
	return (
		<div className="sd" data-component="StoreDiff">
			<p className="sd-lead">
				{b
					? `What each run left in the graph's store, ${labels[1]} against ${labels[0]}`
					: `What ${labels[0]} changed in the graph's store`}
			</p>
			{changedOf(rows).map((row) => (
				<Item key={row.open} row={row} />
			))}
			<OutsideReads reads={outsideReadsOf(a, b)} labels={labels} />
			{b && (
				<>
					<Folded
						rows={rows.filter((row) => row.group === "same")}
						became="both left alike"
						testId="pair-store-same"
					/>
					<Folded
						rows={rows.filter((row) => row.group === "unchanged")}
						became="neither changed"
						testId="pair-store-unchanged"
					/>
				</>
			)}
		</div>
	);
}
