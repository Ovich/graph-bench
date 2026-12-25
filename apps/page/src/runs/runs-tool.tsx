// A view over a range: the one page every view of the Runs page is made with. What is opened is one of its rows or a run;
// the filter goes through every row read, of all runs, and says how many it leaves of how many; a run none of whose rows
// it leaves goes. A view says what its rows are and what the pane shows of one.
import type { RangeRun, RangeTotals } from "@graph-bench/contracts";
import { type ReactNode, useEffect, useState } from "react";
import { countOf } from "../lib/amount-words";
import { Loading } from "../lib/loading";
import { ToolPage } from "../lib/tool-page";
import { runKeyOf, threadWordOf } from "./run-divider";
import type { ListedRun } from "./run-rows";
import type { RunsPlace } from "./runs-place";

/** What the pane holds: a row, or a run itself. */
type Opened<Row> = { row: Row } | { run: Pick<RangeRun, "graphId" | "name"> };

/** Rows listed together: a run's, or, in another order than time, those of every run. */
interface ListedRows<Row> {
	run?: RangeRun;
	rows: Row[];
}

export function RunsTool<
	Row,
	Listed extends ListedRows<Row> = ListedRun<Row>,
>(props: {
	/** `calls`. */
	name: string;
	/** One row, in words: `call`. */
	noun: string;
	place: RunsPlace;
	/** Every run read, its rows; none before the first answer. */
	runs?: Listed[];
	/** Why the last read failed. */
	problem?: string;
	totals?: RangeTotals;
	facts: ReactNode;
	/** The facts are of the whole range, whatever part of it is read. */
	isOfAll?: boolean;
	/** The view's own narrowing: chips, a node. */
	extra?: ReactNode;
	/** The view asks for every run of the range, narrowed or not. */
	readsAll?: boolean;
	/** Whether it is narrowed by those, and how to undo it. */
	isNarrowed: boolean;
	onWiden: () => void;
	isShown: (row: Row, filter: string) => boolean;
	keyOf: (row: Row) => string;
	isOpenable: (row: Row) => boolean;
	/** The row opened, wherever it was read; the run opened is the place's. */
	opened?: Row;
	onOpen: (row: Row | undefined) => void;
	pane: {
		label: string;
		title: (row: Row) => ReactNode;
		body: (row: Row) => ReactNode;
	};
	/** The list, of the runs the filters leave; `none` when they leave nothing. */
	children: (
		shown: Listed[],
		opened: string | undefined,
		none: ReactNode,
	) => ReactNode;
}) {
	const { runs, place, keyOf } = props;
	const [typed, setTyped] = useState("");
	const at = place.at;
	const opened: Opened<Row> | undefined =
		at?.pane === "run"
			? { run: { graphId: at.graphId, name: at.run } }
			: props.opened && { row: props.opened };
	const openKeyOf = (each: Opened<Row>) =>
		"run" in each
			? runKeyOf(`${each.run.graphId}/${each.run.name}`)
			: keyOf(each.row);
	const leftBy = (filter: string): Listed[] => {
		if (!runs) return [];
		const wanted = filter.trim();
		if (!wanted && !props.isNarrowed) return runs;
		return runs.flatMap((listed) => {
			// a run named whole is asked for with all it holds
			const text = isNamed(listed.run, wanted) ? "" : wanted;
			const rows = listed.rows.filter((row) => props.isShown(row, text));
			return rows.length > 0 ? [{ ...listed, rows }] : [];
		});
	};
	const shown = leftBy(typed);
	const isNarrowed = typed.trim() !== "" || props.isNarrowed;
	// what is looked for may be in any part: they are read one after another, to the range's start
	const { earlier, readsEarlier } = place;
	const readsOn =
		(isNarrowed || props.readsAll) &&
		earlier !== undefined &&
		!readsEarlier &&
		!props.problem;
	// biome-ignore lint/correctness/useExhaustiveDependencies: once for each part.
	useEffect(() => {
		if (readsOn) place.readEarlier?.();
	}, [readsOn, earlier?.before]);
	return (
		<ToolPage<Opened<Row>>
			name={props.name}
			facts={
				<>
					{props.facts}
					{earlier && runs && !props.isOfAll && (
						<span className="fact" data-testid="facts-so-far">
							of the {countOf(runs.length, "run")} read so far
						</span>
					)}
				</>
			}
			placeholder={`Filter ${props.noun}s`}
			onFilter={setTyped}
			extra={
				<>
					{place.thread !== undefined && (
						<button
							type="button"
							className="dt-chip thread-chip"
							aria-pressed="true"
							title={`only the runs of thread ${place.thread}; press for every thread`}
							data-component="thread-chip"
							data-testid="thread-chip"
							onClick={() => place.onThread(undefined)}
						>
							thread {threadWordOf(place.thread)} ×
						</button>
					)}
					{props.extra}
					{runs && isNarrowed && (
						<LeftOf
							left={rowsIn(shown)}
							read={rowsIn(runs)}
							all={place.earlier && props.totals?.rows}
						/>
					)}
				</>
			}
			items={() =>
				opened && "run" in opened
					? shown.flatMap(({ run }) => (run ? [{ run }] : []))
					: shown.flatMap(({ rows }) =>
							rows.filter(props.isOpenable).map((row) => ({ row })),
						)
			}
			keyOf={openKeyOf}
			opened={opened}
			onOpen={(each) => {
				if (each && "run" in each) place.onOpenRun(each.run);
				else if (each) props.onOpen(each.row);
				else if (opened && "run" in opened) place.onOpenRun(undefined);
				else props.onOpen(undefined);
			}}
			pane={{
				label: props.pane.label,
				title: (each) =>
					"run" in each ? (
						<span>
							{each.run.graphId}/{each.run.name}
						</span>
					) : (
						props.pane.title(each.row)
					),
				body: (each) =>
					"run" in each ? place.runPane(each.run) : props.pane.body(each.row),
			}}
		>
			{(_, __, clearFilter) =>
				runs ? (
					<>
						{props.problem && <ReadAgain problem={props.problem} />}
						{props.children(
							shown,
							opened && openKeyOf(opened),
							shown.length === 0 && runs.length > 0 && !earlier && (
								<div className="dt-none" data-testid={`${props.name}-no-match`}>
									No {props.noun} matches{" "}
									{typed.trim() ? <b>{typed}</b> : "this filter"}.{" "}
									<button
										type="button"
										className="show-all"
										data-testid="show-all"
										onClick={() => {
											clearFilter();
											props.onWiden();
										}}
									>
										show all {rowsIn(runs).toLocaleString("en-US")}
									</button>
								</div>
							),
						)}
					</>
				) : props.problem ? (
					<div className="empty" data-testid="range-read-failed">
						The runs could not be read: {firstLineOf(props.problem)}. Trying
						again.
					</div>
				) : (
					<Loading testId="range-reading" what="reading the runs…" />
				)
			}
		</ToolPage>
	);
}

const isNamed = (run: RangeRun | undefined, wanted: string): boolean =>
	run !== undefined && [run.name, run.address].includes(wanted);

const rowsIn = (runs: ListedRows<unknown>[]): number =>
	runs.reduce((sum, { rows }) => sum + rows.length, 0);

const firstLineOf = (problem: string) =>
	(problem.trim().split("\n")[0] ?? "").slice(0, 160).replace(/\.$/, "");

/** `41 of 1,474`; while a part is not read, `41 in the newest 3,000 of 10,240`. */
function LeftOf(props: { left: number; read: number; all?: number }) {
	const words = (n: number) => n.toLocaleString("en-US");
	return (
		<span className="left-of" role="status" data-testid="filter-count">
			<b>{words(props.left)}</b>{" "}
			{props.all && props.all > props.read
				? `in the newest ${words(props.read)} of ${words(props.all)}`
				: `of ${words(props.read)}`}
		</span>
	);
}

/** What came after was not read: what was read stays. The bench's silence is the page's banner to say. */
function ReadAgain(props: { problem: string }) {
	if (!/^\d{3}\b/.test(props.problem)) return null;
	return (
		<div className="read-again" role="status" data-testid="range-read-again">
			What came since could not be read: {firstLineOf(props.problem)}. Trying
			again; what was read stays.
		</div>
	);
}
