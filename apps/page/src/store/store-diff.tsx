// A pair's store as one diff (prototype live-story, T50): the version's store against the original's, item by item, each
// change at its path from the item's key, its values whole; what both left alike and what neither changed folded, counted.
// While the version is not replayed, what the original changed against the seed.
import type { StoreView } from "@graph-bench/contracts";
import { useState } from "react";
import { countOf } from "../lib/amount-words";
import {
	type OutsideRead,
	outsideReadsOf,
	type PairRow,
	type PairSide,
	pairRowsOf,
} from "./pair-rows";
import { SEARCHED_OUTSIDE_WORDS } from "./store-rows";
import { type PathChange, pathChangesOf } from "./value-change";
import "./store-diff.css";

const endOf = (side: PairSide) => (side.has ? side.value : undefined);

/** A value whole, as JSON reads it: a string in its quotes. */
const valueWords = (value: unknown) => JSON.stringify(value, null, 1) ?? "";

const Line = ({ change }: { change: PathChange }) => (
	<>
		{change.how !== "added" && (
			<span className="sd-old">
				<span className="sd-path">{change.path || "the whole value"}</span>
				<span className="sd-sign">−</span>
				<span className="sd-value">{valueWords(change.old)}</span>
			</span>
		)}
		{change.how !== "removed" && (
			<span className="sd-new">
				<span className="sd-path">
					{change.how === "added" ? change.path || "the whole value" : ""}
				</span>
				<span className="sd-sign">+</span>
				<span className="sd-value">{valueWords(change.now)}</span>
			</span>
		)}
	</>
);

function Item({ row, changes }: { row: PairRow; changes: PathChange[] }) {
	return (
		<div className="sd-item" data-testid="pair-store-row">
			<div className="sd-key">
				{row.key}
				<span className="sd-ns">{row.namespace.join(" · ")}</span>
			</div>
			<div className="sd-lines">
				{changes.map((change) => (
					<Line key={`${change.how}${change.path}`} change={change} />
				))}
			</div>
		</div>
	);
}

/** Items held back in a fold: their names once opened. */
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
	const changed = rows.flatMap((row) => {
		const changes = row.b
			? pathChangesOf(endOf(row.a), endOf(row.b))
			: pathChangesOf(row.seed.had ? row.seed.value : undefined, endOf(row.a));
		return changes.length ? [{ row, changes }] : [];
	});
	return (
		<section className="sd" data-testid="pair-store" data-component="StoreDiff">
			<h4>
				Store{" "}
				{/* what it counts, said: items that end apart in the two, never one run's changes as the CLI's `changes (n)` (T127) */}
				<span
					className="xp-faint"
					title={
						b
							? `the items whose value at the end differs between ${labels[0]} and ${labels[1]}; each run's own changes are in its Store tool`
							: `the items ${labels[0]} changed from its seed`
					}
				>
					{b
						? `${labels[1]} against ${labels[0]} · ${countOf(changed.length, "item")} end apart`
						: `${labels[0]} against the seed · ${labels[1]} not replayed yet · ${countOf(changed.length, "item")} changed from the seed`}
				</span>
			</h4>
			<div className="sd-body">
				{changed.map(({ row, changes }) => (
					<Item key={row.open} row={row} changes={changes} />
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
		</section>
	);
}
