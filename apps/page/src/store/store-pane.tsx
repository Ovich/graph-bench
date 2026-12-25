// An item opened from the Store view, its values read whole. From one of a run's operations: what that run changed of it
// against the seed, its value at the run's end, every operation of the run on it, each with the model calls its node made
// at its step. From the items: the same over every run that touched it, and what each run wrote, the newest first.
import {
	type CallRow,
	isSame,
	itemAddressOf,
	type RangeRun,
	type RunDetail,
	type StoreOp,
} from "@graph-bench/contracts";
import { type ReactNode, useMemo, useState } from "react";
import { CallNumbers, type CallPlace, callsOfStep, linkCalls } from "../calls";
import { countOf } from "../lib/amount-words";
import { copyText, JsonViewer, ValueDiff } from "../lib/json-viewer";
import { Loading } from "../lib/loading";
import { momentWordsOf, wholeMomentOf } from "../lib/local-time";
import { runPathOf } from "../lib/run-address";
import { useReadJson } from "../lib/use-read-json";
import { MarkedWords, OutsideRemark } from "./marked-words";
import type { OpLineRow } from "./store-lines";
import {
	foundWords,
	type ItemRow,
	namespaceWords,
	nodeWordsOf,
	rowWordsOf,
	SEARCHED_OUTSIDE_WORDS,
	type StoreRow,
	type StoreRowOp,
} from "./store-rows";
import { useWholeRow } from "./use-run-store";
import { briefWords } from "./value-change";

/** The item of an operation, as its run left it. */
export function OperationPane(props: {
	each: OpLineRow;
	liveSeq: number;
	pickedCall?: string;
	onOpenCall: (call: CallPlace) => void;
}) {
	const { run, row, op } = props.each;
	const whole = useWholeRow(run, row.open, props.liveSeq);
	const path = runPathOf(run.graphId, run.name);
	const detail = useReadJson<RunDetail>(path, props.liveSeq);
	const calls = useReadJson<CallRow[]>(`${path}/calls`, props.liveSeq);
	const callsOf = useMemo(() => {
		if (!detail || !("value" in detail) || !calls || !("value" in calls))
			return () => [];
		const linked = linkCalls(detail.value, calls.value);
		// a called run's step is its own, not this one's
		return ({ nestedRun, step, node }: StoreRowOp) =>
			nestedRun ? [] : callsOfStep(detail.value, linked, step, node);
	}, [detail, calls]);
	return (
		<ItemPane
			{...whole}
			cut={row}
			changedBy="Changed by this run"
			endedAs="Value at the end"
		>
			<section data-component="store-item-ops">
				<h4>{countOf(row.ops.length, "operation")}</h4>
				<Operations
					row={row}
					at={op.seq}
					callsOf={callsOf}
					pickedCall={props.pickedCall}
					onOpenCall={(call) =>
						props.onOpenCall({ graphId: run.graphId, run: run.name, call })
					}
				/>
			</section>
		</ItemPane>
	);
}

/** An item over every run that touched it: before the first that wrote it, after the last. */
export function AcrossRunsPane(props: {
	item: ItemRow;
	liveSeq: number;
	onOpenOp: (run: RangeRun, op: StoreOp) => void;
}) {
	const { item, liveSeq } = props;
	const { first, last } = item.ends;
	const before = useWholeRow(first, item.open, liveSeq);
	const after = useWholeRow(last, item.open, liveSeq);
	const problem = before.problem ?? after.problem;
	const row = before.row &&
		after.row && {
			...item,
			...(item.had && { before: before.row.before }),
			...(item.has && { after: after.row.after }),
		};
	const isOne = item.runs.length === 1;
	const wrote = item.runs.filter(({ row }) => row.writers.length > 0);
	const onlyRead = item.runs.filter(({ row }) => row.writers.length === 0);
	return (
		<ItemPane
			{...(problem && { problem })}
			{...(row && { row })}
			cut={item}
			changedBy={isOne ? "Changed by this run" : "Changed by these runs"}
			endedAs={isOne ? "Value at the end" : `Value after ${last.name}`}
		>
			{wrote.length > 0 && (
				<section data-component="store-item-writes">
					<h4>
						Written by {countOf(wrote.length, "run")}
						{wrote.length > 1 && <small>the newest first</small>}
					</h4>
					{wrote.toReversed().map(({ run, row }) => (
						<WriteOfRun
							key={run.address}
							run={run}
							row={row}
							liveSeq={liveSeq}
							onOpenOp={props.onOpenOp}
						/>
					))}
				</section>
			)}
			{onlyRead.length > 0 && (
				<details className="store-reading-runs" open={wrote.length === 0}>
					<summary>
						{wrote.length > 0 ? "only read" : "read"} by{" "}
						{countOf(onlyRead.length, "run")}
					</summary>
					{onlyRead.toReversed().map(({ run, row }) => (
						<div key={run.address} className="store-write">
							<p>
								<RunOfItem run={run} row={row} onOpenOp={props.onOpenOp} />
								<MarkedWords words={rowWordsOf(row)} />
							</p>
						</div>
					))}
				</details>
			)}
		</ItemPane>
	);
}

function RunOfItem(props: {
	run: RangeRun;
	row: StoreRow;
	onOpenOp: (run: RangeRun, op: StoreOp) => void;
}) {
	const { run, row } = props;
	return (
		<>
			<time dateTime={run.startedAt} title={wholeMomentOf(run.startedAt)}>
				{momentWordsOf(run.startedAt)}
			</time>
			<button
				type="button"
				className="linked"
				title={`${run.address}: its operations in order, this one opened`}
				data-testid="store-open-run"
				onClick={() => row.ops[0] && props.onOpenOp(run, row.ops[0])}
			>
				{run.address}
			</button>
		</>
	);
}

/** What one run wrote of the item: the value it left, whole once asked for. */
function WriteOfRun(props: {
	run: RangeRun;
	row: StoreRow;
	liveSeq: number;
	onOpenOp: (run: RangeRun, op: StoreOp) => void;
}) {
	const { run, row } = props;
	const [isOpen, setOpen] = useState(false);
	const whole = useWholeRow(isOpen ? run : undefined, row.open, props.liveSeq);
	const writes = row.ops.filter(({ op }) => op === "put" || op === "delete");
	const words = rowWordsOf(row);
	return (
		<div className="store-write" data-testid="store-write">
			<p>
				<RunOfItem run={run} row={row} onOpenOp={props.onOpenOp} />
				<MarkedWords
					words={
						row.has && !words.rest?.startsWith(briefWords(row.after))
							? {
									...words,
									rest: `${words.rest ?? ""} ${briefWords(row.after)}`,
								}
							: words
					}
				/>
				{writes.length > 1 && (
					<small>the last of its {writes.length} writes</small>
				)}
				{row.has && (
					<button
						type="button"
						className="linked"
						aria-expanded={isOpen}
						onClick={() => setOpen(!isOpen)}
					>
						{isOpen ? "less" : "whole"}
					</button>
				)}
			</p>
			{isOpen &&
				(whole.row ? (
					<JsonViewer
						value={whole.row.after}
						path={row.key ?? ""}
						openDepth={1}
						toolbar={false}
					/>
				) : whole.problem ? (
					<p className="f">it could not be read whole ({whole.problem})</p>
				) : (
					<Loading testId="store-reading" what="reading it whole…" />
				))}
		</div>
	);
}

/** What was changed of the item and what it ended as, once its values are read whole; what was done to it at once. */
function ItemPane(props: {
	row?: StoreRow;
	problem?: string;
	/** As the list has it. */
	cut: StoreRow;
	changedBy: string;
	endedAs: string;
	children: ReactNode;
}) {
	const { row, cut } = props;
	return (
		<div
			className="chanpane store-pane"
			data-testid="store-item"
			data-component="store-item"
		>
			{cut.outside.size > 0 && (
				<p className="store-outside" data-testid="store-outside">
					<OutsideRemark /> searched outside the seed: {SEARCHED_OUTSIDE_WORDS}
				</p>
			)}
			{cut.search ? (
				<section>
					<h4>
						Searched{" "}
						<small>
							{namespaceWords(cut.namespace)}
							{cut.search.query && ` for "${cut.search.query}"`}
						</small>
					</h4>
					<p>{foundWords({ op: "search", found: cut.search.found })}</p>
				</section>
			) : row ? (
				<Values {...props} row={row} />
			) : props.problem ? (
				<p className="f">
					its values could not be read whole ({props.problem})
				</p>
			) : (
				<Loading testId="store-reading" what="reading it whole…" />
			)}
			{props.children}
		</div>
	);
}

function Values(props: { row: StoreRow; changedBy: string; endedAs: string }) {
	const { row } = props;
	const address = itemAddressOf(row.namespace, row.key ?? "");
	return (
		<>
			{(row.had !== row.has || !isSame(row.before, row.after)) && (
				<section data-component="store-change">
					<h4 title="its end against the seed">{props.changedBy}</h4>
					<ValueDiff
						old={row.had ? row.before : undefined}
						now={row.has ? row.after : undefined}
						path={row.key ?? ""}
					/>
				</section>
			)}
			<section>
				<h4>
					{props.endedAs}
					<button
						type="button"
						className="dt-chip"
						title={`copy ${address} (c)`}
						onClick={() => copyText(address)}
					>
						copy address
					</button>
				</h4>
				{row.has ? (
					<JsonViewer
						key={row.open}
						value={row.after}
						path={row.key ?? ""}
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
		</>
	);
}

/** A run's operations on the item, in order: number, step, what it did, its node and the model calls of that node then. */
function Operations(props: {
	row: StoreRow;
	/** The operation it was opened at. */
	at?: number;
	callsOf?: (op: StoreRowOp) => CallRow[];
	onOpenCall?: (number: string) => void;
	pickedCall?: string;
}) {
	return (
		<div className="store-oplist">
			{props.row.ops.map((op) => (
				<div
					key={op.seq}
					className={op.seq === props.at ? "store-op here" : "store-op"}
					data-testid="store-op"
				>
					<span className="f" title="its place among the run's operations">
						#{op.seq}
					</span>
					<span
						className="f"
						title={op.nestedRun && `as ${op.nestedRun} counts`}
					>
						step {op.step}
					</span>
					<code>{op.op}</code>
					<span className={op.miss ? "found miss" : "found"}>
						{op.miss && <em className="remark warn">miss</em>}
						{props.row.outside.has(op.seq) && <OutsideRemark />}
						{op.op === "get" || op.op === "search" ? foundWords(op) : ""}
					</span>
					<code className="store-node">{nodeWordsOf(op)}</code>
					<span>
						{props.callsOf && props.onOpenCall && (
							<CallNumbers
								calls={props.callsOf(op)}
								picked={props.pickedCall}
								most={2}
								onOpen={props.onOpenCall}
							/>
						)}
					</span>
				</div>
			))}
		</div>
	);
}
