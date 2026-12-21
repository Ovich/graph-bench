// A version's cases and their pairs (prototype `CaseFilters`, `NodeCases`): every one of them from the first replay on, each
// case a grid of its own; which are shown and in what order, on one line. While replays and answers come in nothing moves.
import type {
	CaseSummary,
	PairRow,
	RubricCriterion,
} from "@graph-bench/contracts";
import {
	type CSSProperties,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	AS_RECORDED,
	type CaseFilter,
	type CaseOrder,
	casesInOrder,
	choicesOf,
	EVERY_PAIR,
	firstOrderOf,
	isUnderWay,
	pairsKept,
	sameFilter,
} from "./case-filters";
import { CaseGrid } from "./case-grid";
import { identifierOf, partsOf } from "./criterion-name";
import { casesWordsOf } from "./verdict-figures";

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

/** What the cases go by: as recorded, a question's paired difference, how far their own samples spread, or name; and which
 * end first. While answers come in, only what none of them changes. */
function OrderPick({
	choice: { order, isUnderWay: isMoving, onOrder },
	cases,
}: {
	choice: CaseChoice;
	cases: readonly CaseSummary[];
}) {
	const readings = [
		...new Set(cases.flatMap((each) => each.deltas.map((d) => d.reading))),
	];
	const choices: { choice: CaseOrder["by"]; words: string }[] = [
		{ choice: AS_RECORDED.by, words: "recorded" },
		...(isMoving
			? []
			: [
					...readings.map((reading) => ({
						choice: { delta: reading },
						words: identifierOf(reading),
					})),
					{ choice: { spread: true as const }, words: "spread" },
				]),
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
						? "Lowest first; press for highest first"
						: "Highest first; press for lowest first"
				}
				onClick={() => onOrder({ ...order, lowestFirst: !order.lowestFirst })}
			>
				{order.lowestFirst ? "↑" : "↓"}
			</button>
		</span>
	);
}

/** Which pairs are listed and in what order: chosen over the list, and walked through beside it. */
export interface CaseChoice {
	filter: CaseFilter;
	order: CaseOrder;
	/** Replays or answers are still to come. */
	isUnderWay: boolean;
	/** The pairs kept, grouped by case, in that order. */
	byCase: [string, PairRow[]][];
	onFilter: (filter: CaseFilter, order?: CaseOrder) => void;
	onOrder: (order: CaseOrder) => void;
}

/** The choice for one version's pairs, each time it is opened anew. */
export function useCaseChoice(
	/** What the pairs are of: another, or the same opened again, begins with its own choice. */
	of: string,
	pairs: readonly PairRow[],
	cases: CaseSummary[],
): CaseChoice {
	/** What it was opened with: its first order, and the places that order gave each case; no answer that comes in moves one. */
	const opened = useRef<{
		of: string;
		nth: number;
		first?: CaseOrder;
		ranks?: { of: string; at: Map<string, number> };
	}>({ of, nth: 0 });
	if (opened.current.of !== of)
		opened.current = { of, nth: opened.current.nth + 1 };
	const { nth } = opened.current;
	const [chosen, setChosen] = useState<{
		nth: number;
		filter?: CaseFilter;
		order?: CaseOrder;
	}>({ nth });
	const held = chosen.nth === nth ? chosen : { nth };
	const { filter = EVERY_PAIR } = held;
	const underWay = isUnderWay(pairs);
	if (cases.length)
		opened.current.first ??= underWay ? AS_RECORDED : firstOrderOf(cases);
	const order = held.order ?? opened.current.first ?? AS_RECORDED;
	const byOrder = JSON.stringify(order);
	if (cases.length && opened.current.ranks?.of !== byOrder)
		opened.current.ranks = {
			of: byOrder,
			at: new Map(
				casesInOrder(cases, order).map((each, at) => [each.case, at]),
			),
		};
	const ranks = opened.current.ranks?.at;
	const byCase = useMemo(() => {
		const kept = Map.groupBy(
			pairsKept(filter, pairs, cases),
			(row) => row.case,
		);
		const rankOf = (name: string) => ranks?.get(name) ?? ranks?.size ?? 0;
		return [...kept].sort(([one], [other]) => rankOf(one) - rankOf(other));
	}, [pairs, filter, cases, ranks]);
	const choose = (more: { filter?: CaseFilter; order?: CaseOrder }) =>
		setChosen({ ...held, ...more });
	return {
		filter,
		order,
		isUnderWay: underWay,
		byCase,
		onFilter: (next, by) =>
			choose({ filter: next, ...(by && !underWay ? { order: by } : {}) }),
		onOrder: (next) => choose({ order: next }),
	};
}

/** Kept free between the panel's edge and what is brought to it. */
const ROOM = 12;

/** A row brought into what its panel shows, with its case's band where both fit; the panel moved up or down alone. */
function inSight(row: HTMLElement | null | undefined) {
	const panel = row?.closest("[data-pane]");
	const frame = panel?.getBoundingClientRect();
	if (!row || !panel || !frame) return;
	const at = row.getBoundingClientRect();
	const band = row.closest(".xp-case")?.getBoundingClientRect() ?? at;
	const isBoth = at.bottom - band.top <= frame.height - 2 * ROOM;
	const top = (isBoth ? band.top : at.top) - ROOM;
	const bottom = at.bottom + ROOM;
	if (top < frame.top) panel.scrollTop -= frame.top - top;
	else if (bottom > frame.bottom) {
		// read from its top, it stays there while the row shows; else its title goes whole, never cut
		const isAtTop = panel.scrollTop === 0;
		if (isAtTop && at.top < frame.bottom - ROOM) return;
		const title = panel.querySelector(".xp-sub")?.getBoundingClientRect();
		panel.scrollTop += Math.max(
			bottom - frame.bottom,
			isAtTop && title ? title.bottom - frame.top : 0,
		);
	}
}

/** A character of the names' type, in pixels. */
const CHARACTER = 7.3;
/** The column of the cases' names: as wide as the longest, its room around it with it, in these bounds. */
const NAME = { least: 72, most: 190, around: 30 };
const nameWidthOf = (names: readonly string[]): number =>
	Math.min(
		NAME.most,
		Math.max(
			NAME.least,
			...names.map((name) => Math.ceil(name.length * CHARACTER) + NAME.around),
		),
	);
/** The narrowest a criterion's longest part is read in, and no cell under its answer. */
const CELL_LEAST = 80;
const leastOf = (readings: readonly { reading: string }[]): number =>
	Math.max(
		CELL_LEAST,
		...readings.flatMap(({ reading }) =>
			partsOf(reading).map((part) => Math.ceil(part.length * CHARACTER)),
		),
	);

export function CaseList(props: {
	pairs: readonly PairRow[];
	cases: CaseSummary[];
	/** The threads the cases come from: what a verdict counts. */
	threads: number;
	a: string;
	b: string;
	/** Its judges were asked. */
	isAsked: boolean;
	questions: ReadonlyMap<string, RubricCriterion>;
	choice: CaseChoice;
	shown?: string;
	onPair: (pair: string) => void;
}) {
	const { pairs, a, b, cases, shown } = props;
	const { order, byCase } = props.choice;
	const list = useRef<HTMLDivElement>(null);
	// a case out of sight takes the room it will have: its band's, as high as the names in it make it
	const [band, setBand] = useState<number>();
	const [firstCase] = byCase[0] ?? [];
	// biome-ignore lint/correctness/useExhaustiveDependencies: the first case's band is measured, whichever that is.
	useLayoutEffect(() => {
		const first = list.current?.querySelector<HTMLElement>(".xp-case-head");
		if (!first) return;
		const measure = () => setBand(first.offsetHeight);
		measure();
		const watch = new ResizeObserver(measure);
		watch.observe(first);
		return () => watch.disconnect();
	}, [firstCase]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the pair shown is brought into view once it, whose it is, or the room of the cases over it changes.
	useEffect(() => {
		inSight(list.current?.querySelector<HTMLElement>('[aria-pressed="true"]'));
	}, [shown, b, band]);
	const readings = pairs[0]?.readings ?? [];
	const summaryOf = useMemo(
		() => new Map(cases.map((each) => [each.case, each])),
		[cases],
	);
	const deltaOn =
		"delta" in order.by
			? order.by.delta
			: "recorded" in order.by
				? readings[0]?.reading
				: undefined;
	const caseCount = new Set(pairs.map((row) => row.case)).size;
	return (
		<section data-component="NodeCases">
			<div className="cases-h">
				<h3>Cases</h3>
				<span
					className="xp-faint"
					title="Each conversation counts once in a result, however many cases and pairs it has."
				>
					{pairs.length} {pairs.length === 1 ? "pair" : "pairs"} ·{" "}
					{casesWordsOf(caseCount, props.threads)}
				</span>
				<span className="picks">
					<ShowPick choice={props.choice} pairs={pairs} cases={cases} />
					{cases.length > 1 && (
						<OrderPick choice={props.choice} cases={cases} />
					)}
				</span>
			</div>
			<div
				className="plist"
				data-component="CasePick"
				ref={list}
				style={
					{
						"--of": readings.length,
						...(band ? { "--band": `${band}px` } : {}),
						"--first": `${nameWidthOf(cases.map((each) => each.case))}px`,
						"--least": `${leastOf(readings)}px`,
						"--rows": Math.ceil(pairs.length / Math.max(1, caseCount)),
					} as CSSProperties
				}
			>
				{byCase.map(([name, rows]) => (
					<CaseGrid
						key={name}
						name={name}
						rows={rows}
						summary={summaryOf.get(name)}
						deltaOn={deltaOn}
						a={a}
						b={b}
						isAsked={props.isAsked}
						questions={props.questions}
						{...(rows.some(({ id }) => id === shown) ? { shown } : {})}
						onPair={props.onPair}
					/>
				))}
			</div>
			<SidewaysBar of={list} />
		</section>
	);
}

/**
 * The cases' own sideways bar, held at the foot of the panel while they are in sight: theirs is under the last case, out of
 * reach on a long list. Shown only where they are wider than the panel; it and the cases move together.
 */
function SidewaysBar({ of }: { of: RefObject<HTMLDivElement | null> }) {
	const bar = useRef<HTMLDivElement>(null);
	const [wide, setWide] = useState(0);
	useEffect(() => {
		const list = of.current;
		if (!list) return;
		const measure = () =>
			setWide(list.scrollWidth > list.clientWidth + 1 ? list.scrollWidth : 0);
		const watch = new ResizeObserver(measure);
		watch.observe(list);
		if (list.firstElementChild) watch.observe(list.firstElementChild);
		const follow = () => {
			if (bar.current && bar.current.scrollLeft !== list.scrollLeft)
				bar.current.scrollLeft = list.scrollLeft;
		};
		list.addEventListener("scroll", follow);
		measure();
		return () => {
			watch.disconnect();
			list.removeEventListener("scroll", follow);
		};
	}, [of]);
	if (!wide) return null;
	return (
		<div
			className="xp-sideways"
			ref={bar}
			aria-hidden="true"
			data-testid="cases-sideways"
			onScroll={(event) => {
				const list = of.current;
				if (list && list.scrollLeft !== event.currentTarget.scrollLeft)
					list.scrollLeft = event.currentTarget.scrollLeft;
			}}
		>
			<div style={{ width: wide }} />
		</div>
	);
}
