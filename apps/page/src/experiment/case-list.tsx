// A version's cases and their pairs (prototype `CaseFilters`, `NodeCases`): every one of them from the first replay on, each
// case a grid of its own under one band of the criteria's names (prototype cases-band); which are shown and in what order,
// on one line. While replays and answers come in nothing moves.
import type {
	CaseSummary,
	OverviewVersion,
	PairReadingSummary,
	PairRow,
	RubricCriterion,
	UntriedCase,
} from "@graph-bench/contracts";
import {
	type CSSProperties,
	Fragment,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { countOf } from "../lib/amount-words";
import { Explained } from "../lib/explained";
import { FactsTip } from "../lib/facts-tip";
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
	readingsOf,
	sameFilter,
} from "./case-filters";
import { CaseGrid, ON_LATER_RUBRIC, type Unanswered } from "./case-grid";
import { CasesUntried } from "./cases-untried";
import { CriterionName, identifierOf, pieceWidthOf } from "./criterion-name";
import { deltaTipOf } from "./mark-tips";
import { replayNameOf } from "./pair-answer";
import { casesWordsOf } from "./verdict-figures";
import { inWaves, replaysIn, type Wave, WaveBand } from "./wave-band";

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
	isOriginal,
}: {
	choice: CaseChoice;
	cases: readonly CaseSummary[];
	/** Against itself it has no difference to go by. */
	isOriginal: boolean;
}) {
	const readings = isOriginal
		? []
		: [...new Set(cases.flatMap((each) => each.deltas.map((d) => d.reading)))];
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
	/** The pairs kept, grouped by case, in that order, under the wave that brought them. */
	waves: Wave[];
	onFilter: (filter: CaseFilter, order?: CaseOrder) => void;
	onOrder: (order: CaseOrder) => void;
}

/** The choice for one version's pairs, each time it is opened anew. */
export function useCaseChoice(
	/** What the pairs are of: another, or the same opened again, begins with its own choice. */
	of: string,
	pairs: readonly PairRow[],
	cases: CaseSummary[],
	/** The question a version is told by: its cases go by it at first. */
	mainQuestion?: string,
	/** What each wave of the version added, once there are several. */
	added?: OverviewVersion["waves"],
	/** The original's: one list, a case come since it was opened on top (runs-cases-waves#D36). */
	isOriginal = false,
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
		opened.current.first ??= underWay
			? AS_RECORDED
			: firstOrderOf(cases, mainQuestion);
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
	const waves = useMemo(() => {
		const kept: Map<string, PairRow[]> = Map.groupBy(
			pairsKept(filter, pairs, cases),
			(row) => row.case,
		);
		// played, and none of them replayed yet
		if (!pairs.length) for (const { case: name } of cases) kept.set(name, []);
		const rankOf = (name: string) =>
			ranks?.get(name) ?? (isOriginal ? -1 : (ranks?.size ?? 0));
		return inWaves(
			[...kept].sort(([one], [other]) => rankOf(one) - rankOf(other)),
			pairs,
			isOriginal ? undefined : added,
		);
	}, [pairs, filter, cases, ranks, added, isOriginal]);
	const choose = (more: { filter?: CaseFilter; order?: CaseOrder }) =>
		setChosen({ ...held, ...more });
	return {
		filter,
		order,
		isUnderWay: underWay,
		waves,
		onFilter: (next, by) =>
			choose({ filter: next, ...(by && !underWay ? { order: by } : {}) }),
		onOrder: (next) => choose({ order: next }),
	};
}

/** Kept free between the panel's edge and what is brought to it. */
const ROOM = 12;

/** A row brought into what its panel shows under the cases' band, with its case's head line where both fit; the panel moved
 * up or down alone. */
function inSight(row: HTMLElement | null | undefined, band: number) {
	const panel = row?.closest("[data-pane]");
	const frame = panel?.getBoundingClientRect();
	if (!row || !panel || !frame) return;
	const at = row.getBoundingClientRect();
	const head = row.closest(".xp-case")?.getBoundingClientRect() ?? at;
	const isBoth = at.bottom - head.top <= frame.height - band - 2 * ROOM;
	const top = (isBoth ? head.top : at.top) - ROOM;
	const bottom = at.bottom + ROOM;
	if (top < frame.top + band) panel.scrollTop -= frame.top + band - top;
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

/** The band's head over the cases' and the pairs' names. */
const LEAD = "case · pair";
/** A character of the names' type, of the answers' (11 px mono), and of the band's lead (12 px sans), in pixels. */
const CHARACTER = 7.3;
const ANSWER_CHARACTER = 6.7;
const LEAD_CHARACTER = 6.5;
/** The lead's room around it: the names' inset on its left, its cell's on its right. */
const LEAD_AROUND = 14;
/** Under the lead, which side each answer is: `original → v21`, as the cells write it; the original alone has its replays. */
const sidesWordsOf = (a: string, b: string) =>
	a === b ? "its replays" : `${a} → ${b}`;
/** The column the lead stands over, read whole in its own type: it is no case's name, a mono one's width is not its. */
const leadWidthOf = (a: string, b: string): number =>
	Math.ceil(Math.max(LEAD.length, sidesWordsOf(a, b).length) * LEAD_CHARACTER) +
	LEAD_AROUND;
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
/** The widest answer a cell can hold, known before any is in, so that none that comes in moves a column. */
const widestAnswerOf = (
	{ grader }: PairReadingSummary,
	a: string,
	b: string,
): string =>
	grader === "pairwise"
		? [a, b, "tie"].reduce((one, other) =>
				other.length > one.length ? other : one,
			)
		: grader === "single"
			? "4.5 · 4.5"
			: "88 % → 88 %";
/** A cell's room around its answer, a head's around its name. */
const ANSWER_AROUND = 12;
const NAME_AROUND = 8;
/** The narrowest the cells are: their widest answer. */
const answersLeastOf = (
	readings: readonly PairReadingSummary[],
	a: string,
	b: string,
): number =>
	Math.max(
		0,
		...readings.map(
			(reading) =>
				Math.ceil(widestAnswerOf(reading, a, b).length * ANSWER_CHARACTER) +
				ANSWER_AROUND,
		),
	);
/** The widest two replays of the same code say, whatever their numbers: a case has fewer than a hundred. */
const DIFFERS_WIDEST = `differs: ${replayNameOf(88)}`;
/** The narrowest a cell is with its answer short: `−100`, `▲`. */
const COMPACT_LEAST = Math.ceil(4 * ANSWER_CHARACTER) + 1;
/** ` · 3 replays each`, where every case has as many; nothing where they have not. */
export const replaysWordsOf = (
	pairs: readonly Pick<PairRow, "case" | "replays">[],
): string => {
	const counts = new Set(
		Map.groupBy(pairs, (pair) => pair.case)
			.values()
			.map(replaysIn),
	);
	const [each] = counts;
	return counts.size === 1 && each !== undefined
		? ` · ${countOf(each, "replay")} each`
		: "";
};

/** `12 cases`; with some picked for the version, those counted and those out of the count, `8 cases, 1 picked`; `1 case,
 * picked` while there are no others (runs-cases-waves#D4). */
const countedWordsOf = (
	cases: number,
	picked: number,
	conversations: number,
): string =>
	picked && picked < cases
		? `${casesWordsOf(cases - picked, conversations)}, ${picked} picked`
		: `${casesWordsOf(cases, conversations)}${picked ? ", picked" : ""}`;

/** The room `picked` takes after a case's name, and `disputed`. */
const PICKED_WORD = 56;
const DISPUTED_WORD = 66;
/** A case's paired difference, and the room between two columns. */
const DELTA = 58;
const GAP = 6;
/** How wide the cases are with each criterion at its least. */
const casesWide = (first: number, leasts: readonly number[]) =>
	leasts.reduce((sum, least) => sum + least + GAP, first) + DELTA + GAP;

export function CaseList(props: {
	pairs: readonly PairRow[];
	cases: CaseSummary[];
	/** The threads the cases come from: what a verdict counts. */
	threads: number;
	/** The experiment's other cases: in no count, no order and no filter of these. */
	untried?: readonly UntriedCase[] | undefined;
	/** The cases the line at work runs. */
	inRound?: readonly string[] | undefined;
	/** What to say to the agent for the rest of the cases. */
	ask?: string | undefined;
	/** Conversations being played, not cases yet. */
	playing?: number | undefined;
	/** Nothing more will run. */
	isEnded?: boolean;
	a: string;
	b: string;
	/** Those where what the right answer is is unclear. */
	disputed: readonly string[];
	/** What its pairs with no answer yet say. */
	unanswered: Unanswered;
	questions: ReadonlyMap<string, RubricCriterion>;
	/** The question a version is told by; none before one is asked. */
	mainQuestion?: string | undefined;
	choice: CaseChoice;
	shown?: string;
	onPair: (pair: string) => void;
}) {
	const { pairs, a, b, cases, shown } = props;
	const { order, waves, filter } = props.choice;
	const { inRound = [] } = props;
	const list = useRef<HTMLDivElement>(null);
	const bandBox = useRef<HTMLDivElement>(null);
	// the band's height, which a pair brought into view keeps clear of, and the cases' width, which says names or numbers
	const [band, setBand] = useState(0);
	const [room, setRoom] = useState<number>();
	useLayoutEffect(() => {
		const [over, under] = [bandBox.current, list.current];
		if (!over || !under) return;
		const measure = () => {
			setBand(over.offsetHeight);
			setRoom(under.clientWidth);
		};
		measure();
		const watch = new ResizeObserver(measure);
		watch.observe(over);
		watch.observe(under);
		return () => watch.disconnect();
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the pair shown is brought into view once it, whose it is, or the room of the band over it changes.
	useEffect(() => {
		inSight(
			list.current?.querySelector<HTMLElement>('[aria-pressed="true"]'),
			band,
		);
	}, [shown, b, band]);
	const isOriginal = a === b;
	// the original's own list holds every case from the moment it is played; once replays are asked, those left out are its rest
	const untried = isOriginal
		? !pairs.length
			? []
			: cases.filter(
					({ case: name }) => !pairs.some((row) => row.case === name),
				)
		: (props.untried ?? []);
	// of the original, a replay left over is read on nothing
	const readings = readingsOf(pairs);
	const names = readings.map(({ reading }) => reading);
	const picked = cases.filter((each) => each.picked);
	const first = Math.max(
		nameWidthOf([...cases, ...untried].map((each) => each.case)) +
			(picked.length ? PICKED_WORD : 0) +
			(props.disputed.length ? DISPUTED_WORD : 0),
		leadWidthOf(a, b),
	);
	const answersLeast = isOriginal
		? answersLeastOf(readings, DIFFERS_WIDEST, DIFFERS_WIDEST)
		: answersLeastOf(readings, a, b);
	const named = names.map((name) =>
		Math.max(answersLeast, pieceWidthOf(name) + NAME_AROUND),
	);
	// the criteria named where they fit, over lines at their hyphens; else their numbers; else, their answers short too
	const fits = (leasts: number[]) =>
		room === undefined || room >= casesWide(first, leasts);
	const numbered = names.map(() => answersLeast);
	const isNumbered = !fits(named);
	const isCompact = isNumbered && !fits(numbered);
	const leasts = isCompact
		? names.map(() => COMPACT_LEAST)
		: isNumbered
			? numbered
			: named;
	const summaryOf = useMemo(
		() => new Map(cases.map((each) => [each.case, each])),
		[cases],
	);
	// two replays of the same code have no difference to go by
	const deltaOn = isOriginal
		? undefined
		: "delta" in order.by
			? order.by.delta
			: "recorded" in order.by
				? props.mainQuestion
				: undefined;
	const counted = pairs.filter((row) => !row.onLaterRubric);
	const caseCount = pairs.length
		? new Set(counted.map((row) => row.case)).size
		: cases.length;
	const laterCount = pairs.length
		? new Set(pairs.map((row) => row.case)).size - caseCount
		: 0;
	/** What a round under way runs is the newest wave. */
	const newest = Math.max(0, ...waves.map(({ n = 0 }) => n));
	const hasUntried = untried.length > 0 && "all" in filter;
	return (
		<section
			data-component="NodeCases"
			style={
				{
					// with no question asked, one track for how far each replay is
					"--tracks":
						leasts
							// what is to improve is read first
							.map((least, at) => `minmax(${least}px, ${at ? 1 : 1.5}fr)`)
							.join(" ") || "minmax(0, 1fr)",
					"--wide": `${casesWide(first, leasts)}px`,
					"--first": `${first}px`,
					"--delta": `${DELTA}px`,
					"--rows": Math.ceil(counted.length / Math.max(1, caseCount)),
				} as CSSProperties
			}
		>
			<div className="cases-h">
				<h3>
					<Explained
						says={
							<FactsTip
								component="CasesTip"
								title="Cases"
								facts={[
									{
										name: "units",
										says: "1 conversation, 1 case, several replays. Each conversation counts once in a result.",
									},
									{
										name: "a row",
										says: isOriginal
											? "one replay of the original, or two judged against each other"
											: `one pair: a replay of ${a === "original" ? "the original" : a} against one of ${b}`,
									},
								]}
							/>
						}
					>
						Cases
					</Explained>
				</h3>
				<span className="xp-faint">
					{inRound.length
						? [
								`${inRound.length} in this round`,
								untried.length &&
									`${untried.length} ${isOriginal ? "not replayed" : `not tried by ${b}`} yet`,
							]
								.filter(Boolean)
								.join(" · ")
						: `${countedWordsOf(caseCount, picked.length, props.threads)}${replaysWordsOf(counted)}${untried.length ? ` · ${untried.length} not tried by ${isOriginal ? "the original" : b}` : ""}`}
					{props.playing ? `, ${props.playing} being played` : ""}
					{laterCount > 0 && ` · ${laterCount} more ${ON_LATER_RUBRIC}`}
				</span>
				<span className="picks">
					<ShowPick choice={props.choice} pairs={pairs} cases={cases} />
					{cases.length > 1 && (
						<OrderPick
							choice={props.choice}
							cases={cases}
							isOriginal={isOriginal}
						/>
					)}
				</span>
			</div>
			<CasesBand
				box={bandBox}
				list={list}
				names={names}
				questions={props.questions}
				isNumbered={isNumbered}
				deltaOn={deltaOn}
				a={a}
				b={b}
			/>
			<div className="plist" data-component="CasePick" ref={list}>
				{waves.map(({ n, byCase }) => (
					<Fragment key={n ?? 0}>
						{n !== undefined && <WaveBand n={n} byCase={byCase} />}
						{byCase.map(([name, rows]) => (
							<CaseGrid
								key={name}
								name={name}
								rows={rows}
								summary={summaryOf.get(name)}
								deltaOn={deltaOn}
								a={a}
								b={b}
								unanswered={props.unanswered}
								isCompact={isCompact}
								isInRound={
									inRound.includes(name) && (n === undefined || n === newest)
								}
								isDisputed={props.disputed.includes(name)}
								{...(rows.some(({ id }) => id === shown) ? { shown } : {})}
								onPair={props.onPair}
							/>
						))}
					</Fragment>
				))}
				{hasUntried && (
					<CasesUntried
						version={b}
						untried={untried}
						tried={caseCount}
						isEnded={props.isEnded ?? false}
						ask={props.ask}
					/>
				)}
			</div>
			<SidewaysBar of={list} />
		</section>
	);
}

/** Two boxes that go sideways together: either moved, the other follows. */
function useSideways(
	one: RefObject<HTMLElement | null>,
	other: RefObject<HTMLElement | null>,
	isThere: boolean,
) {
	useEffect(() => {
		const [from, to] = [one.current, other.current];
		if (!isThere || !from || !to) return;
		const follow = (moved: HTMLElement, after: HTMLElement) => () => {
			if (after.scrollLeft !== moved.scrollLeft)
				after.scrollLeft = moved.scrollLeft;
		};
		const [forth, back] = [follow(from, to), follow(to, from)];
		forth();
		from.addEventListener("scroll", forth);
		to.addEventListener("scroll", back);
		return () => {
			from.removeEventListener("scroll", forth);
			to.removeEventListener("scroll", back);
		};
	}, [one, other, isThere]);
}

/**
 * The criteria's names once over all the cases, on their tracks: at the panel's top while the cases are in sight, sideways
 * with them, by their bar, the keyboard or a sideways wheel over it. A name goes over lines at its hyphens; where its column
 * can't hold even that, its place in the results; the name and the question in the tooltip.
 */
function CasesBand(props: {
	box: RefObject<HTMLDivElement | null>;
	list: RefObject<HTMLDivElement | null>;
	names: readonly string[];
	questions: ReadonlyMap<string, RubricCriterion>;
	isNumbered: boolean;
	/** The criterion the cases' paired difference is on, when they go by one. */
	deltaOn?: string | undefined;
	a: string;
	b: string;
}) {
	const { box, list, deltaOn } = props;
	const track = useRef<HTMLDivElement>(null);
	useSideways(list, track, true);
	useEffect(() => {
		const [over, cases] = [box.current, list.current];
		if (!over || !cases) return;
		const onWheel = (event: WheelEvent) => {
			const by = event.shiftKey ? event.deltaY : event.deltaX;
			if (!by) return;
			event.preventDefault();
			cases.scrollLeft += by;
		};
		over.addEventListener("wheel", onWheel, { passive: false });
		return () => over.removeEventListener("wheel", onWheel);
	}, [box, list]);
	return (
		<div className="xp-band" ref={box} data-component="CasesBand">
			<div className="xp-band-track" ref={track}>
				<div className="xp-band-grid">
					<span className="pid">
						{LEAD}{" "}
						<small
							title={
								props.a === props.b
									? undefined
									: "Each answer: the first version's, then the second's"
							}
						>
							{sidesWordsOf(props.a, props.b)}
						</small>
					</span>
					{props.names.map((name, at) => (
						<span key={name}>
							<CriterionName
								name={name}
								asked={props.questions.get(name)}
								{...(props.isNumbered ? { n: at + 1 } : { isBreakable: true })}
							/>
						</span>
					))}
					<span className="delta">
						{deltaOn !== undefined && (
							<Explained says={deltaTipOf(props.a, props.b, deltaOn)}>
								Δ
							</Explained>
						)}
					</span>
				</div>
			</div>
		</div>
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
		measure();
		return () => watch.disconnect();
	}, [of]);
	useSideways(of, bar, wide > 0);
	if (!wide) return null;
	return (
		<div
			className="xp-sideways"
			ref={bar}
			aria-hidden="true"
			data-testid="cases-sideways"
		>
			<div style={{ width: wide }} />
		</div>
	);
}
