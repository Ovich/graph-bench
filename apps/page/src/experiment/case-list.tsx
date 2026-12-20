// A comparison's cases and their pairs (prototype `CaseFilters`, `NodeCases`): every case open, its pairs under it, each a
// row of the answers on each question under the one band that names them; which are shown and in what order, on one line. A
// row opens its pair.
import {
	type CaseSummary,
	casesText,
	type PairRow,
} from "@graph-bench/contracts";
import {
	type CSSProperties,
	memo,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	type CaseFilter,
	type CaseOrder,
	casesInOrder,
	choicesOf,
	deltaOf,
	deltaWords,
	EVERY_PAIR,
	firstOrderOf,
	pairsKept,
	sameFilter,
} from "./case-filters";
import { pairAnswerOf } from "./pair-answer";
import { Tag } from "./verdict-parts";

/** One of several, each in its words. */
function Pick<Choice>(props: {
	label: string;
	says: string;
	choices: readonly { choice: Choice; words: string }[];
	at: number;
	isOn?: boolean;
	testId?: string;
	onPick: (choice: Choice) => void;
}) {
	return (
		<label>
			<span className="xp-faint">{props.label}</span>
			<select
				value={props.at}
				className={props.isOn ? "on" : undefined}
				aria-label={props.says}
				title={props.choices[props.at]?.words}
				data-testid={props.testId}
				onChange={(event) => {
					const picked = props.choices[Number(event.target.value)];
					if (picked) props.onPick(picked.choice);
				}}
			>
				{props.choices.map(({ words }, at) => (
					<option key={words} value={at}>
						{words}
					</option>
				))}
			</select>
		</label>
	);
}

/** Which pairs are shown: all, or those of one kind; anything but all is marked, and let go of with ×. */
function ShowPick(props: {
	choice: CaseChoice;
	pairs: readonly PairRow[];
	cases: readonly CaseSummary[];
}) {
	const { filter, onFilter } = props.choice;
	const choices = choicesOf(filter, props.pairs, props.cases);
	const isOn = !("all" in filter);
	return (
		<span data-component="CaseFilters">
			<Pick
				label="show"
				says="which pairs are shown"
				testId="cases-shown"
				isOn={isOn}
				choices={choices.map(({ filter: choice, words }) => ({
					choice,
					words,
				}))}
				at={choices.findIndex((each) => sameFilter(each.filter, filter))}
				onPick={(next) => onFilter(next)}
			/>
			{isOn && (
				<button
					type="button"
					aria-label="show all"
					onClick={() => onFilter(EVERY_PAIR)}
				>
					×
				</button>
			)}
		</span>
	);
}

/** What the cases go by: a question's paired difference, how far their own samples spread, or name; and which end first. */
function OrderPick({
	choice: { order, onOrder },
	cases,
}: {
	choice: CaseChoice;
	cases: readonly CaseSummary[];
}) {
	const readings = [
		...new Set(cases.flatMap((each) => each.deltas.map((d) => d.reading))),
	];
	const choices: { choice: CaseOrder["by"]; words: string }[] = [
		...readings.map((reading) => ({
			choice: { delta: reading },
			words: reading,
		})),
		{ choice: { spread: true }, words: "spread" },
		{ choice: { name: true }, words: "name" },
	];
	return (
		<span data-component="CaseOrder">
			<Pick
				label="by"
				says="order the cases by"
				choices={choices}
				at={choices.findIndex(
					(each) => JSON.stringify(each.choice) === JSON.stringify(order.by),
				)}
				onPick={(by) => onOrder({ ...order, by })}
			/>
			<button
				type="button"
				aria-label={order.lowestFirst ? "lowest first" : "highest first"}
				title={
					order.lowestFirst
						? "lowest first; press for the highest"
						: "highest first; press for the lowest"
				}
				onClick={() => onOrder({ ...order, lowestFirst: !order.lowestFirst })}
			>
				{order.lowestFirst ? "↑" : "↓"}
			</button>
		</span>
	);
}

/** A case's line: its name, pairs, worse · same · better, the paired difference ordered by, and the unstable flag. */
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
					title="worse · same · better, over every pair and criterion"
				>
					{summary.wtl.losses}·{summary.wtl.ties}·{summary.wtl.wins}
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

/** The choice for one comparison's pairs; another comparison begins with its own. */
export function useCaseChoice(
	/** What the pairs are of: another begins with its own choice. */
	of: string,
	pairs: readonly PairRow[],
	cases: CaseSummary[],
): CaseChoice {
	const [chosen, setChosen] = useState<{
		of?: string;
		filter?: CaseFilter;
		order?: CaseOrder;
	}>({});
	const held = chosen.of === of ? chosen : {};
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
		setChosen({ ...held, ...more, of });
	return {
		filter,
		order,
		byCase,
		onFilter: (next, by) =>
			choose({ filter: next, ...(by ? { order: by } : {}) }),
		onOrder: (next) => choose({ order: next }),
	};
}

/** A case and its pairs, each pair's answers in the columns the band over the list names. */
const CaseRows = memo(function CaseRows(props: {
	name: string;
	rows: readonly PairRow[];
	summary?: CaseSummary;
	deltaReading?: string;
	a: string;
	b: string;
	/** The pair open, when it is one of these. */
	shown?: string;
	onPair: (pair: string) => void;
}) {
	const { rows, a, b } = props;
	return (
		<details
			className="pcase"
			style={{ "--rows": rows.length } as CSSProperties}
			open
		>
			<CaseHead
				name={props.name}
				pairs={rows.length}
				summary={props.summary}
				deltaReading={props.deltaReading}
			/>
			{rows.map((row) => (
				<button
					type="button"
					className="prow"
					key={row.id}
					aria-pressed={row.id === props.shown}
					data-pair={row.id}
					onClick={() => props.onPair(row.id)}
				>
					<span className="pid">{row.id}</span>
					{row.readings.map((reading) => {
						const { words, lean, isSplit, title } = pairAnswerOf(reading, a, b);
						return (
							<span
								key={reading.reading}
								className={`ab ${lean}${isSplit ? " xp-split" : ""}`}
								title={title}
							>
								{words}
							</span>
						);
					})}
				</button>
			))}
		</details>
	);
});

/** A row brought into what its panel shows under the band, the panel moved up or down alone. */
function inSight(row: HTMLElement | null | undefined, band: Element | null) {
	const panel = row?.closest("[data-pane]");
	if (!row || !panel) return;
	const fold = row.closest("details");
	if (fold) fold.open = true;
	const [at, frame] = [
		row.getBoundingClientRect(),
		panel.getBoundingClientRect(),
	];
	const top = frame.top + (band?.clientHeight ?? 0);
	if (at.top < top) panel.scrollTop -= top - at.top;
	else if (at.bottom > frame.bottom)
		panel.scrollTop += at.bottom - frame.bottom;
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
	const { pairs, a, b, cases, shown } = props;
	const { order, byCase } = props.choice;
	const list = useRef<HTMLDivElement>(null);
	const band = useRef<HTMLDivElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the pair shown is brought into view once it, or whose it is, changes.
	useEffect(() => {
		inSight(
			list.current?.querySelector<HTMLElement>('[aria-pressed="true"]'),
			band.current,
		);
	}, [shown, b]);
	const readings = pairs[0]?.readings ?? [];
	const summaryOf = useMemo(
		() => new Map(cases.map((each) => [each.case, each])),
		[cases],
	);
	const deltaReading = "delta" in order.by ? order.by.delta : undefined;
	const caseCount = new Set(pairs.map((row) => row.case)).size;
	const counted = (
		<>
			<h3>Cases</h3>
			<span
				className="xp-faint"
				title="a result counts the threads: cases of one conversation, or of one input, count as one"
			>
				{pairs.length} {pairs.length === 1 ? "pair" : "pairs"} ·{" "}
				{casesText(caseCount, props.threads)}
			</span>
		</>
	);
	// nothing asked of them yet: each case is a line, its replays to open
	if (!readings.length)
		return (
			<section data-component="NodeCases">
				<div className="cases-h">{counted}</div>
				<div className="unjudged" ref={list}>
					{byCase.map(([name, rows]) => (
						<div key={name}>
							<code>{name}</code>
							<span>
								{rows.map(({ id }) => (
									<button
										type="button"
										key={id}
										aria-pressed={id === shown}
										data-pair={id}
										onClick={() => props.onPair(id)}
									>
										{id}
									</button>
								))}
							</span>
						</div>
					))}
				</div>
			</section>
		);
	/** The band and the rows are one table: moved sideways, the one takes the other with it. */
	const follow = (from: HTMLElement, to: HTMLElement | null) => {
		if (to && to.scrollLeft !== from.scrollLeft)
			to.scrollLeft = from.scrollLeft;
	};
	return (
		<section
			data-component="NodeCases"
			style={{ "--of": readings.length } as CSSProperties}
		>
			<div className="cases-h">
				{counted}
				<span className="picks">
					<ShowPick choice={props.choice} pairs={pairs} cases={cases} />
					{cases.length > 1 && (
						<OrderPick choice={props.choice} cases={cases} />
					)}
				</span>
			</div>
			<div
				className="phead"
				ref={band}
				onScroll={(event) => follow(event.currentTarget, list.current)}
			>
				<div>
					<span className="pid" />
					{readings.map(({ reading }) => (
						<span key={reading} title={reading}>
							{reading}
						</span>
					))}
				</div>
			</div>
			<div
				className="plist"
				data-component="CasePick"
				ref={list}
				onScroll={(event) => follow(event.currentTarget, band.current)}
			>
				{byCase.map(([name, rows]) => {
					const summary = summaryOf.get(name);
					return (
						<CaseRows
							key={name}
							name={name}
							rows={rows}
							{...(summary ? { summary } : {})}
							{...(deltaReading ? { deltaReading } : {})}
							a={a}
							b={b}
							{...(rows.some(({ id }) => id === shown) ? { shown } : {})}
							onPair={props.onPair}
						/>
					);
				})}
			</div>
		</section>
	);
}
