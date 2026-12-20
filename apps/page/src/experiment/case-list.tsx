// A version's cases and their pairs (prototype `CaseFilters`, `NodeCases`): every one of them from the first replay on, each
// case a grid of its own; which are shown and in what order, on one line. While replays and answers come in nothing moves.
import {
	type CaseSummary,
	casesText,
	type PairRow,
	type RubricCriterion,
} from "@graph-bench/contracts";
import {
	type CSSProperties,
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

/** The choice for one version's pairs; another begins with its own. */
export function useCaseChoice(
	/** What the pairs are of: another begins with its own choice. */
	of: string,
	pairs: readonly PairRow[],
	cases: CaseSummary[],
	/** The person has moved or opened something of it. */
	isTouched = false,
): CaseChoice {
	const [chosen, setChosen] = useState<{
		of?: string;
		filter?: CaseFilter;
		order?: CaseOrder;
	}>({});
	const held = chosen.of === of ? chosen : {};
	const { filter = EVERY_PAIR } = held;
	const underWay = isUnderWay(pairs);
	// the cases stay where they are while answers come in, and after, under the hand of who touched them, until opened again
	const still = useRef({ of, isStill: false, isTouched: false });
	if (still.current.of !== of)
		still.current = { of, isStill: false, isTouched: false };
	still.current.isTouched ||= isTouched || chosen.of === of;
	still.current.isStill =
		underWay || (still.current.isStill && still.current.isTouched);
	const { isStill } = still.current;
	const first = useMemo(
		() => (isStill ? AS_RECORDED : firstOrderOf(cases)),
		[cases, isStill],
	);
	const order = held.order ?? first;
	const byCase = useMemo(() => {
		const kept = Map.groupBy(
			pairsKept(filter, pairs, cases),
			(row) => row.case,
		);
		const rank = new Map(
			casesInOrder(cases, order).map((each, at) => [each.case, at]),
		);
		const rankOf = (name: string) => rank.get(name) ?? rank.size;
		return [...kept].sort(([one], [other]) => rankOf(one) - rankOf(other));
	}, [pairs, filter, cases, order]);
	const choose = (more: { filter?: CaseFilter; order?: CaseOrder }) =>
		setChosen({ ...held, ...more, of });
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

/** A row brought into what its panel shows, with its case's band where both fit; the panel moved up or down alone. */
function inSight(row: HTMLElement | null | undefined) {
	const panel = row?.closest("[data-pane]");
	const frame = panel?.getBoundingClientRect();
	if (!row || !panel || !frame) return;
	const at = row.getBoundingClientRect();
	const band = row.closest(".xp-case")?.getBoundingClientRect() ?? at;
	const top = at.bottom - band.top <= frame.height ? band.top : at.top;
	if (top < frame.top) panel.scrollTop -= frame.top - top;
	else if (at.bottom > frame.bottom)
		panel.scrollTop += at.bottom - frame.bottom;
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
					title="a result counts the threads: cases of one conversation, or of one input, count as one"
				>
					{pairs.length} {pairs.length === 1 ? "pair" : "pairs"} ·{" "}
					{casesText(caseCount, props.threads)}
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
		</section>
	);
}
