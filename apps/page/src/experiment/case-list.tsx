// A comparison's cases and their pairs (prototype `CaseFilters`, `NodeCases`): the pairs grouped by case, each case with
// its wins, ties and losses, its paired difference and its spread (unstable flagged), in the order chosen; each row a
// pair's answers per criterion, narrowed by the filters (`case-filters.ts`); a row opens the pair.
import {
	type CaseSummary,
	casesText,
	type PairReadingSummary,
	type PairRow,
} from "@graph-bench/contracts";
import { useMemo, useState } from "react";
import {
	type CaseFilter,
	type CaseOrder,
	casesInOrder,
	deltaOf,
	deltaWords,
	filtersOf,
	firstOrderOf,
	keepsPair,
	sameFilter,
} from "./case-filters";
import { Tag } from "./verdict-parts";

/** Which side a reading's answers lean to on this pair: drawn green for the second version, red for the first. */
function leanOf(reading: PairReadingSummary): "b" | "a" | "t" | "none" {
	if (reading.bShare !== undefined)
		return reading.bShare > 0.5 ? "b" : reading.bShare < 0.5 ? "a" : "t";
	if (reading.a === undefined || reading.b === undefined) return "none";
	return reading.b > reading.a ? "b" : reading.b < reading.a ? "a" : "t";
}

const gradeWords = (value: number | undefined, grader: string) => {
	if (value === undefined) return "–";
	if (grader === "programmatic") return value >= 1 ? "✓" : "✕";
	return Number.isInteger(value) ? String(value) : value.toFixed(1);
};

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
				<span className="faint">by</span>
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
		<summary className="pcase-h">
			<code>{props.name}</code>
			<span className="faint">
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
					className="num wtl"
					title="wins · ties · losses of the second version, over every pair and criterion"
				>
					{summary.wtl.wins}·{summary.wtl.ties}·{summary.wtl.losses}
				</span>
			)}
			{delta !== undefined && (
				<span
					className={`num pdelta ${delta > 0 ? "ok" : delta < 0 ? "err" : ""}`}
					title={`paired difference on ${deltaReading}, second version minus first, on this case`}
				>
					Δ {deltaWords(delta)}
				</span>
			)}
		</summary>
	);
}

export function CaseList(props: {
	pairs: PairRow[];
	cases: CaseSummary[];
	/** The threads the cases come from: what a verdict counts. */
	threads: number;
	a: string;
	b: string;
	shown?: string;
	onPair: (pair: string) => void;
}) {
	const { pairs, a, b, cases } = props;
	const [filter, setFilter] = useState<CaseFilter>({ all: true });
	const [order, setOrder] = useState<CaseOrder>(() => firstOrderOf(cases));
	const readings = pairs[0]?.readings ?? [];
	const unstable = useMemo(
		() =>
			new Set(cases.filter((each) => each.unstable).map((each) => each.case)),
		[cases],
	);
	const summaryOf = useMemo(
		() => new Map(cases.map((each) => [each.case, each])),
		[cases],
	);
	const byCase = useMemo(() => {
		const kept = Map.groupBy(
			pairs.filter((row) => keepsPair(filter, row, unstable)),
			(row) => row.case,
		);
		const ordered = casesInOrder(cases, order).map((each) => each.case);
		const rank = (name: string) => {
			const at = ordered.indexOf(name);
			return at === -1 ? ordered.length : at;
		};
		return [...kept].sort(([one], [other]) => rank(one) - rank(other));
	}, [pairs, filter, unstable, cases, order]);
	const deltaReading = "delta" in order.by ? order.by.delta : undefined;
	const deltaReadings = [
		...new Set(cases.flatMap((each) => each.deltas.map((d) => d.reading))),
	];
	const caseCount = new Set(pairs.map((row) => row.case)).size;
	return (
		<section className="xd-cases" data-component="NodeCases">
			<div className="cases-h">
				<b>Cases</b>
				<span
					className="faint"
					title="a verdict counts the threads: cases of one conversation, or of one input, count as one"
				>
					{pairs.length} {pairs.length === 1 ? "pair" : "pairs"} ·{" "}
					{casesText(caseCount, props.threads)}
				</span>
				{cases.length > 1 && (
					<CaseOrderPick
						order={order}
						readings={deltaReadings}
						onOrder={setOrder}
					/>
				)}
			</div>
			<fieldset
				className="filters"
				aria-label="which pairs"
				data-component="CaseFilters"
			>
				{filtersOf(readings).map((each) => (
					<button
						type="button"
						key={each.words}
						aria-pressed={sameFilter(each.filter, filter)}
						onClick={() => setFilter(each.filter)}
					>
						{each.words}
						<span>
							{
								pairs.filter((row) => keepsPair(each.filter, row, unstable))
									.length
							}
						</span>
					</button>
				))}
			</fieldset>
			{byCase.length === 0 && (
				<p className="faint xd-empty-line">No pair here.</p>
			)}
			<div className="pairs" data-component="CasePick">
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
								<span className="faint">{row.id}</span>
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
