// A version's cases and their pairs (prototype `CaseFilters`, `NodeCases`): every one of them from the first replay on, each
// case a grid of its own under one band of the criteria's names (prototype cases-band); which are shown and in what order,
// on one line. While replays and answers come in nothing moves.
import type {
	CaseStand,
	CaseSummary,
	OverviewExperiment,
	OverviewVersion,
	PairRow,
	RubricCriterion,
	ThreadsUnnamed,
	UntriedCase,
} from "@graph-bench/contracts";
import {
	type CSSProperties,
	type ReactNode,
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
import { Live } from "../lib/pulse";
import {
	CaseCover,
	casesIn,
	inWorkWords,
	type Stands,
	standWords,
} from "./case-cover";
import {
	AS_LISTED,
	type CaseFilter,
	type CaseOrder,
	casesInOrder,
	choicesOf,
	EVERY_PAIR,
	isUnderWay,
	pairsKept,
	readingsOf,
	sameFilter,
} from "./case-filters";
import { CaseGrid, UntriedCaseRow } from "./case-grid";
import { CriterionName, identifierOf } from "./criterion-name";
import { casesWithNoRun, NO_RUN, standsOnRuns } from "./listed-cases";
import { deltaTipOf } from "./mark-tips";
import {
	ON_LATER_RUBRIC,
	pairStandingsOf,
	replayPlacesOf,
} from "./pair-standing";
import { sinceOf } from "./verdict-figures";
import { EarlierRubricTag } from "./verdict-parts";
import { replaysIn } from "./wave-segments";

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

/** Which cases are shown: all, or those of one kind; anything but all is marked, and let go of with ×. */
function ShowPick(props: {
	choice: CaseChoice;
	pairs: readonly PairRow[];
	cases: readonly CaseSummary[];
}) {
	const { filter, inAll, onFilter } = props.choice;
	const choices = choicesOf(filter, props.pairs, props.cases, inAll);
	const isOn = !("all" in filter);
	return (
		<span data-component="CaseFilters">
			<Pick
				label="show"
				says="which cases are shown"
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

/** What the cases go by: the experiment's list, a question's paired difference, how far their own samples spread, or name; and which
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
		{ choice: AS_LISTED.by, words: "list" },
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
	/** The cases with a pair kept, in that order, and in their places among them those nothing was asked of. */
	listed: CaseListed[];
	/** How many there are with all of them shown. */
	inAll: number;
	onFilter: (filter: CaseFilter) => void;
	onOrder: (order: CaseOrder) => void;
}

/** A case as it is listed: with its pairs, or in one line where nothing was asked of it, or no run fills it yet. */
export interface CaseListed {
	name: string;
	rows: readonly PairRow[];
	untried?: UntriedCase;
	hasNoRun?: true;
}

/** The names of all of them in this order: the experiment's own list; one that isn't in it, after it. By what was answered, a
 * case nothing was asked of goes last. */
function namesInOrder(
	order: CaseOrder,
	cases: CaseSummary[],
	untried: readonly { case: string }[],
	every: OverviewExperiment["everyCase"],
): string[] {
	const unasked = untried.map(
		({ case: name }): CaseSummary => ({
			case: name,
			pairs: 0,
			deltas: [],
			spread: { value: 0 },
			unstable: false,
		}),
	);
	const placeOf = new Map(every.map((each, at) => [each.case, at]));
	const all = [...cases, ...unasked].sort(
		(one, other) =>
			(placeOf.get(one.case) ?? every.length) -
			(placeOf.get(other.case) ?? every.length),
	);
	const isOfAll = "listed" in order.by || "name" in order.by;
	return (
		isOfAll
			? casesInOrder(all, order)
			: [
					...casesInOrder(
						all.filter((each) => !unasked.includes(each)),
						order,
					),
					...all.filter((each) => unasked.includes(each)),
				]
	).map((each) => each.case);
}

const NO_CASE: OverviewExperiment["everyCase"] = [];

/** The choice for one version's pairs, each time it is opened anew. */
export function useCaseChoice(
	/** What the pairs are of: another, or the same opened again, begins with its own choice. */
	of: string,
	pairs: readonly PairRow[],
	cases: CaseSummary[],
	/** The experiment's other cases: nothing of them was asked of the version. */
	untried?: readonly UntriedCase[],
	/** Every case of the experiment, in the order of its list. */
	every: OverviewExperiment["everyCase"] = NO_CASE,
): CaseChoice {
	/** The places its order gave each case: no answer that comes in, and no wave, moves one. */
	const opened = useRef<{
		of: string;
		nth: number;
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
	const { filter = EVERY_PAIR, order = AS_LISTED } = held;
	const underWay = isUnderWay(pairs);
	const byOrder = JSON.stringify(order);
	const rest = useMemo(
		() =>
			untried ??
			// of the original, once some are asked for, those no line asked for yet
			(pairs.length
				? cases.filter(
						({ case: name }) => !pairs.some((row) => row.case === name),
					)
				: []),
		[untried, pairs, cases],
	);
	/** Of the list, those the version's own read says nothing of: no run fills them yet, or it isn't read yet. */
	const others = useMemo(() => {
		const known = new Set([...cases, ...rest].map((each) => each.case));
		return every.filter((each) => !known.has(each.case));
	}, [every, cases, rest]);
	if (
		cases.length + rest.length + others.length &&
		opened.current.ranks?.of !== byOrder
	)
		opened.current.ranks = {
			of: byOrder,
			at: new Map(
				namesInOrder(
					order,
					cases.filter((each) => !rest.includes(each)),
					[...rest, ...others],
					every,
				).map((name, at) => [name, at]),
			),
		};
	const ranks = opened.current.ranks?.at;
	const listed = useMemo((): CaseListed[] => {
		const kept: Map<string, PairRow[]> = Map.groupBy(
			pairsKept(filter, pairs, cases),
			(row) => row.case,
		);
		// they have their run, and none of them is replayed yet
		if (!pairs.length) for (const { case: name } of cases) kept.set(name, []);
		// come since it was opened: after those there
		const rankOf = ({ name }: CaseListed) =>
			ranks?.get(name) ?? ranks?.size ?? 0;
		return [
			...[...kept].map(([name, rows]): CaseListed => ({ name, rows })),
			...("all" in filter ? rest : []).map(
				(each): CaseListed => ({ name: each.case, rows: [], untried: each }),
			),
			...("all" in filter ? casesWithNoRun({ everyCase: others }) : []).map(
				(each): CaseListed => ({
					name: each.case,
					rows: [],
					hasNoRun: true,
				}),
			),
		].sort((one, other) => rankOf(one) - rankOf(other));
	}, [pairs, filter, cases, ranks, rest, others]);
	const inAll =
		(pairs.length ? new Set(pairs.map((row) => row.case)).size : cases.length) +
		rest.length +
		casesWithNoRun({ everyCase: others }).length;
	const choose = (more: { filter?: CaseFilter; order?: CaseOrder }) =>
		setChosen({ ...held, ...more });
	return {
		filter,
		order,
		isUnderWay: underWay,
		listed,
		inAll,
		onFilter: (next) => choose({ filter: next }),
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
const LEAD = "case · replay";
/** A character of the band's lead (12 px sans), in pixels. */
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
/** The least a criterion's column is, whatever its name: its cells' widest usual answer, `✓ → ✓`, and the room around it. */
const CELL_LEAST = 50;
/** What the count of the cases leaves to its tip: how often each is replayed, where all are as often; what a result counts
 * them as; how many were picked (runs-cases-waves#D38). */
export function countFactsOf(props: {
	pairs: readonly Pick<PairRow, "case" | "replays">[];
	/** Those counted; none while a wave is at work, whose cases are still to be judged. */
	cases?: number | undefined;
	/** What a verdict counts them as: cases of one thread once. */
	threads: number;
	picked: number;
}): { name: string; says: string }[] {
	const { cases, threads, picked } = props;
	const counts = new Set(
		Map.groupBy(props.pairs, (pair) => pair.case)
			.values()
			.map(replaysIn),
	);
	const [each] = counts;
	return [
		...(counts.size === 1 && each !== undefined
			? [{ name: "replays", says: `${countOf(each, "replay")} of each case` }]
			: []),
		...(cases !== undefined && threads < cases
			? [
					{
						name: "in a result",
						says: `these ${cases} cases count as ${threads}: those of one thread, or with the same input, count once`,
					},
				]
			: []),
		...(picked ? [{ name: "picked", says: `${picked} of them by name` }] : []),
	];
}

/** `5 of 6 criteria judged`, where some have every answer and others don't: a criterion added is judged by itself, the
 * others' answers kept. */
function criteriaJudgedWords(pairs: readonly PairRow[]): string | undefined {
	const names = readingsOf(pairs).map(({ reading }) => reading);
	const judged = names.filter((name) =>
		pairs.every(({ readings }) =>
			readings.some((each) => each.reading === name && !each.pending),
		),
	).length;
	return judged && judged < names.length
		? `${judged} of ${countOf(names.length, "criterion", "criteria")} judged`
		: undefined;
}

/** Every case of this list is judged: nothing of it to come, nor to try. */
/** A case of the original with no replay in this list and a stand of its own: it was asked for by a version's final check. */
const elsewhereWordsOf = (stand: CaseStand | undefined) =>
	stand === "judged"
		? { says: "judged in a final check" }
		: stand === "replayed"
			? { says: "replayed for a final check, not judged" }
			: {};

const isAllJudged = (stands: Stands) =>
	stands.includes("judged") && stands.every((each) => each === "judged");

/** `6 replayed · 2 judged` in work, `8 judged · 4 not tried by v1` after: the number of each alone, the rest on its tip. */
function CountWords(props: {
	/** On the cases that have a run. */
	stands: Stands;
	version: string;
	cases: number;
	pairs: readonly PairRow[];
	picked: number;
	threads: number;
	onUntried: () => void;
}) {
	const { stands, version, picked, threads, pairs } = props;
	const judged = casesIn(stands, "judged");
	const inWork = inWorkWords(stands);
	const notJudged = casesIn(stands, "not judged");
	const open = casesIn(stands, "not tried");
	const words = inWork
		? [
				inWork.replayed,
				...(inWork.partly ? [inWork.partly] : []),
				// no case has every answer yet: what is in is said by criterion, never as nothing judged
				(!judged && criteriaJudgedWords(pairs)) || inWork.judged,
			]
		: stands.length
			? [
					...(judged ? [`${judged} judged`] : []),
					...(notJudged ? [`${notJudged} not judged`] : []),
				]
			: [countOf(props.cases, "case")];
	const facts = countFactsOf({
		pairs,
		cases:
			inWork || notJudged ? undefined : stands.length ? judged : props.cases,
		threads,
		picked,
	});
	// all of the list judged: the boxes say it
	const said = isAllJudged(stands) ? "" : words.join(" · ");
	return (
		<>
			{said && facts.length > 0 ? (
				<Explained
					says={<FactsTip component="CountTip" title={said} facts={facts} />}
				>
					{said}
				</Explained>
			) : (
				said
			)}
			{open > 0 && (
				<>
					{said && " · "}
					<button type="button" className="xp-link" onClick={props.onUntried}>
						{open} {standWords("not tried", version)}
					</button>
				</>
			)}
		</>
	);
}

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
	/** The cases the line at work runs. */
	inRound?: readonly string[] | undefined;
	/** Where the version stands on every case of the experiment, and which cases those are. */
	stands?: OverviewVersion["stands"];
	replaysIn?: OverviewVersion["replaysIn"];
	everyCase: OverviewExperiment["everyCase"];
	/** Of the original: what came in and no case names yet. */
	unnamed?: OverviewExperiment["unnamed"];
	/** Each criterion's number in the results over them. */
	numbers?: ReadonlyMap<string, number>;
	/** Under the head, what could be run next. */
	offer?: ReactNode;
	/** What the judges said of them is of a rubric changed since. */
	isOnEarlierRubric?: boolean;
	/** Of the original before any replay: how many each case will have, their rows in their places already. */
	replaysToCome?: number;
	a: string;
	b: string;
	/** Those where what the right answer is is unclear. */
	disputed: readonly string[];
	/** What goes on in the experiment: its pairs with no answer yet say it. */
	now?: OverviewExperiment["now"];
	questions: ReadonlyMap<string, RubricCriterion>;
	/** The question a version is told by; none before one is asked. */
	mainQuestion?: string | undefined;
	choice: CaseChoice;
	shown?: string;
	onPair: (pair: string) => void;
}) {
	const { pairs, a, b, cases, shown } = props;
	const { order, listed } = props.choice;
	const { stands, everyCase } = props;
	const showsOf = useMemo(
		() => new Map(everyCase.map((each) => [each.case, each.shows])),
		[everyCase],
	);
	const runOf = useMemo(
		() => new Map(everyCase.map((each) => [each.case, each.run])),
		[everyCase],
	);
	const noRun = casesWithNoRun({ everyCase }).length;
	const hasRuns = cases.length + pairs.length > 0;
	const list = useRef<HTMLDivElement>(null);
	const bandBox = useRef<HTMLDivElement>(null);
	const isOriginal = a === b;
	// of the original, a replay left over is read on nothing
	const readings = readingsOf(pairs);
	const names = readings.map(({ reading }) => reading);
	/** The original's cases before a criterion: nothing to name over them, nothing to choose among. */
	const hasCriteria = !isOriginal || names.length > 0;
	// the band's height, which a pair brought into view keeps clear of
	const [band, setBand] = useState(0);
	useLayoutEffect(() => {
		const over = hasCriteria && bandBox.current;
		if (!over) return;
		const measure = () => setBand(over.offsetHeight);
		measure();
		const watch = new ResizeObserver(measure);
		watch.observe(over);
		return () => watch.disconnect();
	}, [hasCriteria]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the pair shown is brought into view once it, whose it is, or the room of the band over it changes.
	useEffect(() => {
		inSight(
			list.current?.querySelector<HTMLElement>('[aria-pressed="true"]'),
			band,
		);
	}, [shown, b, band]);
	const { now, inRound } = props;
	const standings = useMemo(
		() => pairStandingsOf(pairs, { now, a, b, inRound }),
		[pairs, now, a, b, inRound],
	);
	const places = useMemo(() => replayPlacesOf(pairs), [pairs]);
	const picked = cases.filter((each) => each.picked);
	// the lead's and the replays' alone: a case's name has its whole line
	const first = leadWidthOf(a, b);
	const leasts = names.map(() => CELL_LEAST);
	const summaryOf = useMemo(
		() => new Map(cases.map((each) => [each.case, each])),
		[cases],
	);
	// two replays of the same code have no difference to go by
	const deltaOn = isOriginal
		? undefined
		: "delta" in order.by
			? order.by.delta
			: "listed" in order.by
				? props.mainQuestion
				: undefined;
	const counted = pairs.filter((row) => !row.onLaterRubric);
	const onRuns = stands ? standsOnRuns(stands, everyCase) : [];
	const standOf = new Map(
		everyCase.map((each, at) => [each.case, stands?.[at]]),
	);
	const caseCount = pairs.length
		? new Set(counted.map((row) => row.case)).size
		: cases.length;
	const laterCount = pairs.length
		? new Set(pairs.map((row) => row.case)).size - caseCount
		: 0;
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
										says: "A case is one input to your graph, by its name in the experiment's file, and the run that fills it, replayed several times. Cases of one thread, or with the same input, count once in a result.",
									},
									{
										name: "a row",
										says: isOriginal
											? "one replay of the original, or two judged against each other"
											: `one replay of ${b}, judged against one of ${a === "original" ? "the original" : a}`,
									},
									{
										name: "a cell",
										says: isOriginal
											? "= the same, ≠ judges found one replay better; Y yes, N no; ✓ passed, ✕ failed"
											: "↑ better, = the same, ↓ worse; Y yes, N no; ✓ passed, ✕ failed, before and after the change",
									},
									...(isAllJudged(onRuns)
										? countFactsOf({
												pairs: counted,
												cases: casesIn(onRuns, "judged"),
												threads: props.threads,
												picked: picked.length,
											})
										: []),
								]}
							/>
						}
					>
						Cases
					</Explained>
				</h3>
				{stands && (
					<CaseCover
						version={b}
						stands={stands}
						replaysIn={props.replaysIn}
						cases={everyCase}
						isAtRest={!props.inRound}
						isLarge
					/>
				)}
				<span className="xp-faint">
					{hasRuns && (
						<CountWords
							stands={onRuns}
							version={b}
							cases={caseCount}
							pairs={counted}
							picked={picked.length}
							threads={props.threads}
							onUntried={() =>
								list.current
									?.querySelector('[data-component="UntriedCase"]')
									?.scrollIntoView({ block: "center", behavior: "smooth" })
							}
						/>
					)}
					{noRun > 0 && `${hasRuns ? " · " : ""}${noRun} with ${NO_RUN}`}
					{laterCount > 0 &&
						` · ${laterCount} ${stands ? "" : "more "}${ON_LATER_RUBRIC}`}
				</span>
				{props.isOnEarlierRubric && <EarlierRubricTag />}
				{hasCriteria && (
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
				)}
			</div>
			{props.offer}
			{/* the sideways bar is the cases' alone: none under what stands over them */}
			<div>
				{hasCriteria && (
					<CasesBand
						box={bandBox}
						list={list}
						names={names}
						numbers={props.numbers}
						questions={props.questions}
						deltaOn={deltaOn}
						a={a}
						b={b}
					/>
				)}
				<div className="plist" data-component="CasePick" ref={list}>
					{listed.map(({ name, rows, untried, hasNoRun }, at) =>
						untried || hasNoRun ? (
							<UntriedCaseRow
								key={name}
								name={name}
								nth={at + 1}
								shows={showsOf.get(name)}
								run={runOf.get(name)}
								recorded={untried?.recorded}
								{...(hasNoRun
									? { says: NO_RUN }
									: elsewhereWordsOf(standOf.get(name)))}
							/>
						) : (
							<CaseGrid
								key={name}
								name={name}
								nth={at + 1}
								shows={showsOf.get(name)}
								run={runOf.get(name)}
								rows={rows}
								summary={summaryOf.get(name)}
								deltaOn={deltaOn}
								deltaGrader={
									deltaOn === undefined
										? undefined
										: props.questions.get(deltaOn)?.grader
								}
								a={a}
								b={b}
								standings={standings}
								places={places}
								replaysToCome={rows.length ? 0 : (props.replaysToCome ?? 0)}
								isInRound={!isOriginal && inRound?.includes(name) === true}
								isDisputed={props.disputed.includes(name)}
								{...(rows.some(({ id }) => id === shown) ? { shown } : {})}
								onPair={props.onPair}
							/>
						),
					)}
					{props.unnamed && <UnnamedThreads {...props.unnamed} />}
				</div>
				<SidewaysBar of={list} />
			</div>
		</section>
	);
}

/** Recorded while cases wait for their run, under them: a thread leaves as a case names its run. */
function UnnamedThreads({ count, latest }: ThreadsUnnamed) {
	const now = Date.now();
	return (
		<section className="unnamed" data-component="UnnamedThreads">
			<h4>Recorded, not named yet</h4>
			{latest.map(({ thread, said, runs, is, endedAt }) => (
				<UntriedCaseRow
					key={thread}
					isThread
					name={thread}
					shows={said && `“${said}”`}
					says={
						<>
							{is === "running" && <Live />}
							{countOf(runs, "run")} ·{" "}
							{is === "running"
								? "running now"
								: (is ?? (endedAt && `ended ${sinceOf(endedAt, now)}`))}
						</>
					}
				/>
			))}
			{count > latest.length && (
				<p className="xp-faint">and {count - latest.length} more, earlier</p>
			)}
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
 * with them, by their bar, the keyboard or a sideways wheel over it. A name goes over lines at its hyphens, a word
 * longer than its column anywhere; the name whole and the question in the tooltip.
 */
function CasesBand(props: {
	box: RefObject<HTMLDivElement | null>;
	list: RefObject<HTMLDivElement | null>;
	names: readonly string[];
	numbers?: ReadonlyMap<string, number> | undefined;
	questions: ReadonlyMap<string, RubricCriterion>;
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
			{/* biome-ignore lint/a11y/noStaticElementInteractions: nothing to press: it follows the focus of the names in it. */}
			<div
				className="xp-band-track"
				ref={track}
				// the browser leaves a name half under the lead where it is: brought whole beside it
				onFocus={({ target }) =>
					target.scrollIntoView({ block: "nearest", inline: "nearest" })
				}
			>
				<div className="xp-band-grid">
					<span className="pid">
						{props.a === props.b ? "case" : LEAD}{" "}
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
					{props.names.map((name) => (
						<span key={name}>
							<CriterionName
								name={name}
								asked={props.questions.get(name)}
								inPlace={props.numbers?.get(name)}
							/>
						</span>
					))}
					<span className="delta">
						{deltaOn !== undefined && (
							<Explained
								says={deltaTipOf(
									props.a,
									props.b,
									deltaOn,
									props.questions.get(deltaOn)?.grader,
								)}
							>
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
