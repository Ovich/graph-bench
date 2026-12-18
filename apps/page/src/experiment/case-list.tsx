// A comparison's cases and their pairs (prototype `CaseFilters`, `NodeCases`): the pairs grouped by case, each row a
// pair's answers per criterion, narrowed to where a criterion differs or a check fails; a row opens the pair.
import type { PairReadingSummary, PairRow } from "@graph-bench/contracts";
import { useMemo, useState } from "react";

/** What a filter keeps: every pair, those where a reading differs, those where a check fails. */
type CaseFilter = { all: true } | { differs: string } | { checkFails: true };

const isEven = (reading: PairReadingSummary): boolean | undefined => {
	if (reading.bShare !== undefined) return reading.bShare === 0.5;
	if (reading.a === undefined || reading.b === undefined) return undefined;
	return reading.a === reading.b;
};

const failsCheck = (row: PairRow) =>
	row.readings.some(
		(reading) =>
			reading.grader === "programmatic" && (reading.a === 0 || reading.b === 0),
	);

function keeps(filter: CaseFilter, row: PairRow): boolean {
	if ("differs" in filter)
		return row.readings.some(
			(reading) =>
				reading.reading === filter.differs && isEven(reading) === false,
		);
	if ("checkFails" in filter) return failsCheck(row);
	return true;
}

const sameFilter = (one: CaseFilter, other: CaseFilter) =>
	JSON.stringify(one) === JSON.stringify(other);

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

export function CaseList(props: {
	pairs: PairRow[];
	a: string;
	b: string;
	shown?: string;
	onPair: (pair: string) => void;
}) {
	const { pairs, a, b } = props;
	const [filter, setFilter] = useState<CaseFilter>({ all: true });
	const readings = pairs[0]?.readings ?? [];
	const hasChecks = readings.some((each) => each.grader === "programmatic");
	const byCase = useMemo(
		() =>
			Map.groupBy(
				pairs.filter((row) => keeps(filter, row)),
				(row) => row.case,
			),
		[pairs, filter],
	);
	const filters: { filter: CaseFilter; words: string }[] = [
		{ filter: { all: true }, words: "all" },
		...readings.map((reading) => ({
			filter: { differs: reading.reading },
			words: `where ${reading.reading} differs`,
		})),
		...(hasChecks
			? [{ filter: { checkFails: true as const }, words: "a check fails" }]
			: []),
	];
	const cases = new Set(pairs.map((row) => row.case)).size;
	return (
		<section className="xd-cases" data-component="NodeCases">
			<div className="cases-h">
				<b>Cases</b>
				<span className="faint">
					{pairs.length} {pairs.length === 1 ? "pair" : "pairs"} · {cases}{" "}
					{cases === 1 ? "case" : "cases"}
				</span>
			</div>
			<fieldset
				className="filters"
				aria-label="which pairs"
				data-component="CaseFilters"
			>
				{filters.map((each) => (
					<button
						type="button"
						key={each.words}
						aria-pressed={sameFilter(each.filter, filter)}
						onClick={() => setFilter(each.filter)}
					>
						{each.words}
						<span>{pairs.filter((row) => keeps(each.filter, row)).length}</span>
					</button>
				))}
			</fieldset>
			{byCase.size === 0 && (
				<p className="faint xd-empty-line">No pair here.</p>
			)}
			<div className="pairs" data-component="CasePick">
				{[...byCase].map(([name, rows]) => (
					<details
						className="pcase"
						key={name}
						open={
							!("all" in filter) ||
							rows.some((row) => row.id === props.shown) ||
							name === pairs[0]?.case
						}
					>
						<summary className="pcase-h">
							<code>{name}</code>
							<span className="faint">
								{rows.length} {rows.length === 1 ? "pair" : "pairs"}
							</span>
						</summary>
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
											className={`ab ${leanOf(reading)}`}
											title={cell.title}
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
