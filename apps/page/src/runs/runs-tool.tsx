// A view over a range: the one page every view of the Runs page is made with. What is opened is one of its rows or a run;
// the filter goes through every row read, of all runs, and says how many it leaves of how many; a run none of whose rows
// it leaves goes. A view says what its rows are and what the pane shows of one.
import type { RangeRun, RangeTotals } from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { Loading } from "../lib/loading";
import { matchesFilter, ToolPage } from "../lib/tool-page";
import { runKeyOf, threadWordOf } from "./run-divider";
import type { ListedRun } from "./run-rows";
import type { RunsPlace } from "./runs-place";
import { useReadsOn } from "./use-reads-on";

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
	/** The view's own narrowing: chips, a node. */
	extra?: ReactNode;
	/** The view asks for every run of the range, narrowed or not. */
	readsAll?: boolean;
	/** Whether it is narrowed by those, and how to undo it. */
	isNarrowed: boolean;
	onWiden: () => void;
	isShown: (row: Row, filter: string) => boolean;
	keyOf: (row: Row) => string;
	/** Whether the keys go to it; `isNarrowed`: a filter is on. */
	isOpenable: (row: Row, isNarrowed: boolean) => boolean;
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
	const typed = place.filter;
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
			// what its own line says keeps it, with all it holds
			const isSaid = isSaidOf(listed.run, wanted);
			const rows = listed.rows.filter((row) =>
				props.isShown(row, isSaid ? "" : wanted),
			);
			return rows.length > 0 ||
				(!props.isNarrowed && (isSaid || isCallerOf(listed.run, wanted)))
				? [{ ...listed, rows }]
				: [];
		});
	};
	const shown = leftBy(typed);
	const isNarrowed = typed.trim() !== "" || props.isNarrowed;
	// what is looked for may be in any part
	useReadsOn(place, (isNarrowed || !!props.readsAll) && !props.problem);
	return (
		<ToolPage<Opened<Row>>
			name={props.name}
			facts={props.facts}
			placeholder={`Filter ${props.noun}s`}
			filter={typed}
			onFilter={place.onFilter}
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
							rows
								.filter((row) => props.isOpenable(row, isNarrowed))
								.map((row) => ({ row })),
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
							shown.length === 0 && runs.length > 0 && !place.earlier && (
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

const isSaidOf = (run: RangeRun | undefined, wanted: string): boolean =>
	run !== undefined &&
	wanted !== "" &&
	matchesFilter(wanted, run.address, run.threadId);

/** It called the run that is looked for, which may have no row of its own here. */
const isCallerOf = (run: RangeRun | undefined, wanted: string): boolean =>
	matchesFilter(
		wanted,
		...(run?.nested ?? []).map(({ graphId, name }) => `${graphId}/${name}`),
	);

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
