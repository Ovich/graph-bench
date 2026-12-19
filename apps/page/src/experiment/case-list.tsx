// A comparison's cases and their pairs (prototype `CaseFilters`, `NodeCases`): the pairs grouped by case, each case with
// its wins, ties and losses, its paired difference and its spread (unstable flagged), in the order chosen; each row a
// pair's answers per criterion, narrowed by the filters (`case-filters.ts`); a row opens the pair.
import {
	type CaseSummary,
	type CriterionGrader,
	casesText,
	type PairReadingSummary,
	type PairRow,
} from "@graph-bench/contracts";
import { useEffect, useMemo, useRef, useState } from "react";
import { answerWords } from "./answer-words";
import {
	type CaseFilter,
	type CaseOrder,
	casesInOrder,
	deltaOf,
	deltaWords,
	filtersOf,
	firstOrderOf,
	pairsKept,
	sameFilter,
	wentWords,
} from "./case-filters";
import { Tag } from "./verdict-parts";

/** Which side a reading's answers lean to on this pair: drawn green for the second version, red for the first. */
function leanOf(reading: PairReadingSummary): "b" | "a" | "t" | "none" {
	if (reading.bShare !== undefined)
		return reading.bShare > 0.5 ? "b" : reading.bShare < 0.5 ? "a" : "t";
	if (reading.a === undefined || reading.b === undefined) return "none";
	return reading.b > reading.a ? "b" : reading.b < reading.a ? "a" : "t";
}

const gradeWords = (value: number | undefined, grader: CriterionGrader) =>
	value === undefined ? "–" : answerWords(value, grader);

/** A pair's answer on one reading in a cell: `3 · 5`, `✓ · ✕`, or the second version's share of the picks. */
function cellWords(
	reading: PairReadingSummary,
	a: string,
	b: string,
): {
	words: string;
	title: string;
} {
	if (reading.bShare !== undefined) {
		const pick = reading.bShare > 0.5 ? b : reading.bShare < 0.5 ? a : "tie";
		return {
			words: pick,
			title: `${reading.criterion} · ${b} picked in ${Math.round(reading.bShare * 100)} % of the judgings`,
		};
	}
	return {
		words: `${gradeWords(reading.a, reading.grader)} · ${gradeWords(reading.b, reading.grader)}`,
		title: `${reading.criterion} · ${a} ${gradeWords(reading.a, reading.grader)} · ${b} ${gradeWords(reading.b, reading.grader)}`,
	};
}

/** The order picker: which reading's paired difference, spread, or name; and which end first. */
function CaseOrderPick(props: {
	order: CaseOrder;
	readings: string[];
	onOrder: (order: CaseOrder) => void;
}) {
	const { order } = props;
	const choices: { by: CaseOrder["by"]; words: string }[] = [
		...props.readings.map((reading) => ({
			by: { delta: reading },
			words: `Δ ${reading}`,
		})),
		{ by: { spread: true }, words: "spread" },
		{ by: { name: true }, words: "name" },
	];
	const chosen = choices.findIndex(
		(each) => JSON.stringify(each.by) === JSON.stringify(order.by),
	);
	return (
		<span className="corder" data-component="CaseOrder">
			<label>
				<span className="xp-faint">by</span>
				<select
					value={chosen}
					aria-label="order the cases by"
					onChange={(event) => {
						const choice = choices[Number(event.target.value)];
						if (choice) props.onOrder({ ...order, by: choice.by });
					}}
				>
					{choices.map((each, at) => (
						<option key={each.words} value={at}>
							{each.words}
						</option>
					))}
				</select>
			</label>
			<button
				type="button"
				title="turn the order"
				onClick={() =>
					props.onOrder({ ...order, lowestFirst: !order.lowestFirst })
				}
			>
				{order.lowestFirst ? "lowest first ↑" : "highest first ↓"}
			</button>
		</span>
	);
}

/** A case's line: its name, pairs, wins · ties · losses, the paired difference ordered by, and the unstable flag. */
function CaseHead(props: {
	name: string;
	pairs: number;
	summary?: CaseSummary;
	deltaReading?: string;
}) {
	const { summary, deltaReading } = props;
	const delta = deltaReading ? deltaOf(summary, deltaReading) : undefined;
	return (
		<summary>
			<code>{props.name}</code>
			<span className="xp-faint">
				{props.pairs} {props.pairs === 1 ? "pair" : "pairs"}
			</span>
			{summary?.unstable && (
				<Tag
					tone="wait"
					title={`its own samples spread ${Math.round(summary.spread.value * 100)} % of the scale${summary.spread.reading ? ` on ${summary.spread.reading}` : ""}: one sample of it is not to be trusted`}
				>
					unstable
				</Tag>
			)}
			{summary && (
				<span
					className="wtl"
					title="better · the same · worse, over every pair and criterion"
				>
					{summary.wtl.wins}·{summary.wtl.ties}·{summary.wtl.losses}
				</span>
			)}
			{delta !== undefined && (
				<span
					className={`delta ${delta > 0 ? "xp-ok" : delta < 0 ? "xp-err" : "xp-faint"}`}
					title={`paired difference on ${deltaReading}, second version minus first, on this case`}
				>
					Δ {deltaWords(delta)}
				</span>
			)}
		</summary>
	);
}

/** Which pairs are listed and in what order: chosen over the list, and walked through beside it. */
export interface CaseChoice {
	filter: CaseFilter;
	order: CaseOrder;
	/** The pairs kept, grouped by case, in that order. */
	byCase: [string, PairRow[]][];
	onFilter: (filter: CaseFilter, order?: CaseOrder) => void;
	onOrder: (order: CaseOrder) => void;
}

const EVERY_PAIR: CaseFilter = { all: true };

/** The choice for one comparison's pairs; another comparison begins with its own. */
export function useCaseChoice(
	comparison: number | undefined,
	pairs: readonly PairRow[],
	cases: CaseSummary[],
): CaseChoice {
	const [chosen, setChosen] = useState<{
		comparison?: number;
		filter?: CaseFilter;
		order?: CaseOrder;
	}>({});
	const held = chosen.comparison === comparison ? chosen : {};
	const { filter = EVERY_PAIR } = held;
	const first = useMemo(() => firstOrderOf(cases), [cases]);
	const order = held.order ?? first;
	const byCase = useMemo(() => {
		const kept = Map.groupBy(
			pairsKept(filter, pairs, cases),
			(row) => row.case,
		);
		const ordered = casesInOrder(cases, order).map((each) => each.case);
		const rank = (name: string) => {
			const at = ordered.indexOf(name);
			return at === -1 ? ordered.length : at;
		};
		return [...kept].sort(([one], [other]) => rank(one) - rank(other));
	}, [pairs, filter, cases, order]);
	const choose = (more: { filter?: CaseFilter; order?: CaseOrder }) =>
		setChosen({ ...held, ...more, ...(comparison ? { comparison } : {}) });
	return {
		filter,
		order,
		byCase,
		onFilter: (next, by) =>
			choose({ filter: next, ...(by ? { order: by } : {}) }),
		onOrder: (next) => choose({ order: next }),
	};
}

export function CaseList(props: {
	pairs: readonly PairRow[];
	cases: CaseSummary[];
	/** The threads the cases come from: what a verdict counts. */
	threads: number;
	a: string;
	b: string;
	choice: CaseChoice;
	shown?: string;
	onPair: (pair: string) => void;
}) {
	const { pairs, a, b, cases } = props;
	const { filter, order, byCase, onFilter, onOrder } = props.choice;
	const list = useRef<HTMLDivElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the pair shown is brought into view once it changes.
	useEffect(() => {
		list.current
			?.querySelector('[aria-pressed="true"]')
			?.scrollIntoView({ block: "nearest" });
	}, [props.shown]);
	const readings = pairs[0]?.readings ?? [];
	const summaryOf = useMemo(
		() => new Map(cases.map((each) => [each.case, each])),
		[cases],
	);
	const deltaReading = "delta" in order.by ? order.by.delta : undefined;
	const deltaReadings = [
		...new Set(cases.flatMap((each) => each.deltas.map((d) => d.reading))),
	];
	const caseCount = new Set(pairs.map((row) => row.case)).size;
	return (
		<section data-component="NodeCases">
			<div className="cases-h">
				<h3>Cases</h3>
				<span
					className="xp-faint"
					title="a result counts the threads: cases of one conversation, or of one input, count as one"
				>
					{pairs.length} {pairs.length === 1 ? "pair" : "pairs"} ·{" "}
					{casesText(caseCount, props.threads)}
				</span>
				{cases.length > 1 && (
					<CaseOrderPick
						order={order}
						readings={deltaReadings}
						onOrder={onOrder}
					/>
				)}
			</div>
			<fieldset
				className="filters"
				aria-label="which pairs"
				data-component="CaseFilters"
			>
				{"went" in filter && (
					<button
						type="button"
						aria-pressed="true"
						title="every case again"
						data-testid="went-filter"
						onClick={() => onFilter(EVERY_PAIR)}
					>
						{filter.on} {filter.went} <span>{wentWords(filter, cases)}</span> ×
					</button>
				)}
				{filtersOf(readings).map((each) => (
					<button
						type="button"
						key={each.words}
						aria-pressed={sameFilter(each.filter, filter)}
						onClick={() => onFilter(each.filter)}
					>
						{each.words}
						<span>{pairsKept(each.filter, pairs, cases).length}</span>
					</button>
				))}
			</fieldset>
			{byCase.length === 0 && <p className="xp-faint">No pair here.</p>}
			<div data-component="CasePick" ref={list}>
				{byCase.map(([name, rows]) => (
					<details
						className="pcase"
						key={name}
						open={
							!("all" in filter) ||
							rows.some((row) => row.id === props.shown) ||
							name === byCase[0]?.[0]
						}
					>
						<CaseHead
							name={name}
							pairs={rows.length}
							summary={summaryOf.get(name)}
							deltaReading={deltaReading}
						/>
						<div
							className="phead"
							style={{ gridTemplateColumns: columnsOf(readings.length) }}
						>
							<span>#</span>
							{readings.map((reading) => (
								<span key={reading.reading} title={reading.reading}>
									{reading.reading}
								</span>
							))}
						</div>
						{rows.map((row) => (
							<button
								type="button"
								className="prow"
								key={row.id}
								aria-pressed={row.id === props.shown}
								data-pair={row.id}
								style={{ gridTemplateColumns: columnsOf(readings.length) }}
								onClick={() => props.onPair(row.id)}
							>
								<span className="xp-faint">{row.id}</span>
								{row.readings.map((reading) => {
									const cell = cellWords(reading, a, b);
									return (
										<span
											key={reading.reading}
											className={`ab ${leanOf(reading)}${reading.ordersDisagree ? " split" : ""}`}
											title={
												reading.ordersDisagree
													? `${cell.title} · the judges picked differently one way round and the other`
													: cell.title
											}
										>
											{cell.words}
										</span>
									);
								})}
							</button>
						))}
					</details>
				))}
			</div>
		</section>
	);
}

const columnsOf = (readings: number) =>
	`32px repeat(${Math.max(readings, 1)}, minmax(0, 1fr))`;
