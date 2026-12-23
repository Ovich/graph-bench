// A version's cases and their pairs (prototype `CaseFilters`, `NodeCases`): every one of them from the first replay on, each
// case a grid of its own under one band of the criteria's names (prototype cases-band); which are shown and in what order,
// on one line. While replays and answers come in nothing moves.
import type {
	CaseSummary,
	LabelledConversation,
	PairReadingSummary,
	PairRow,
	RoundView,
	RubricCriterion,
} from "@graph-bench/contracts";
import {
	type CSSProperties,
	Fragment,
	type ReactNode,
	type RefObject,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { countOf } from "../lib/amount-words";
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
import { CaseGrid, type Unanswered } from "./case-grid";
import { ConversationHead, type ConversationHeading } from "./case-label";
import {
	CriterionName,
	identifierOf,
	identifierWidthOf,
} from "./criterion-name";
import { casesWordsOf } from "./verdict-figures";
import { HeldBackBand, NotReplayedBand, WaveBand } from "./wave-band";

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
/** Under the lead, which side each answer is: `original → v21`, as the cells write it. */
const sidesWordsOf = (a: string, b: string) => `${a} → ${b}`;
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
/** The narrowest a cell is with its answer short: `−100`, `▲`. */
const COMPACT_LEAST = Math.ceil(4 * ANSWER_CHARACTER) + 1;
/** `3 replays each`, or `17 replays` where the cases have not as many each. */
const replaysWordsOf = (pairs: number, cases: number): string =>
	cases && pairs % cases === 0
		? `${countOf(pairs / cases, "replay")} each`
		: countOf(pairs, "replay");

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
	a: string;
	b: string;
	/** What its pairs with no answer yet say. */
	unanswered: Unanswered;
	questions: ReadonlyMap<string, RubricCriterion>;
	choice: CaseChoice;
	/** Each conversation's head: over its cases while they go as recorded (sequential-testing §4.1 item 6). */
	conversationHeads?: readonly ConversationHeading[];
	shown?: string;
	onPair: (pair: string) => void;
	/** The version's round in waves: its cases under a band a wave, in the pick's order (§4.1 item 8). */
	round?: RoundView | undefined;
	/** The conversations held back for finish. */
	heldBack?: readonly LabelledConversation[] | undefined;
}) {
	const { pairs, a, b, cases, shown } = props;
	const { order, byCase } = props.choice;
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
	const readings = pairs[0]?.readings ?? [];
	const first = Math.max(
		nameWidthOf(cases.map((each) => each.case)),
		leadWidthOf(a, b),
	);
	// the criteria named whole where they fit; else their numbers; else, their answers short too
	const fits = (leasts: number[]) =>
		room === undefined || room >= casesWide(first, leasts);
	const answersLeast = answersLeastOf(readings, a, b);
	const named = readings.map(({ reading }) =>
		Math.max(answersLeast, identifierWidthOf(reading) + NAME_AROUND),
	);
	const numbered = readings.map(() => answersLeast);
	const isNumbered = !fits(named);
	const isCompact = isNumbered && !fits(numbered);
	const leasts = isCompact
		? readings.map(() => COMPACT_LEAST)
		: isNumbered
			? numbered
			: named;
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
	const conversationOf = useMemo(
		() =>
			new Map(
				(props.conversationHeads ?? []).flatMap((head) =>
					head.cases.map((name) => [name, head] as const),
				),
			),
		[props.conversationHeads],
	);
	// a conversation's head over its first case shown, while the cases go as recorded: in another order they part
	const isHeaded = "recorded" in order.by;
	const headedAt = new Set<string>();
	return (
		<section
			data-component="NodeCases"
			style={
				{
					"--tracks": leasts
						.map((least) => `minmax(${least}px, 1fr)`)
						.join(" "),
					"--wide": `${casesWide(first, leasts)}px`,
					"--first": `${first}px`,
					"--delta": `${DELTA}px`,
					"--rows": Math.ceil(pairs.length / Math.max(1, caseCount)),
				} as CSSProperties
			}
		>
			<div className="cases-h">
				<h3>Cases</h3>
				<span
					className="xp-faint"
					title="A pair is one replay of a case on each version. Each conversation counts once in a result, however many cases and pairs it has."
				>
					{casesWordsOf(caseCount, props.threads)} ·{" "}
					{replaysWordsOf(pairs.length, caseCount)}
				</span>
				<span className="picks">
					<ShowPick choice={props.choice} pairs={pairs} cases={cases} />
					{cases.length > 1 && (
						<OrderPick choice={props.choice} cases={cases} />
					)}
				</span>
			</div>
			<CasesBand
				box={bandBox}
				list={list}
				readings={readings.map(({ reading }) => reading)}
				questions={props.questions}
				isNumbered={isNumbered}
				deltaOn={deltaOn}
				a={a}
				b={b}
			/>
			<div className="plist" data-component="CasePick" ref={list}>
				{(props.round?.waves.length && "recorded" in order.by
					? bandedOf(props.round, pairs, cases, byCase, b)
					: byCase.map((grid): Banded => ({ grid }))
				).map((part) => {
					// each band heads its own conversations again (prototype: a conversation's heading in each wave)
					if ("band" in part) {
						headedAt.clear();
						return part.band;
					}
					const [name, rows] = part.grid;
					const conversation = conversationOf.get(name);
					const isFirstOfIt =
						isHeaded &&
						conversation !== undefined &&
						!headedAt.has(conversation.key);
					if (isFirstOfIt) headedAt.add(conversation.key);
					return (
						<Fragment key={`${name}@${part.wave ?? ""}`}>
							{isFirstOfIt && <ConversationHead head={conversation} />}
							<CaseGrid
								name={name}
								rows={rows}
								summary={summaryOf.get(name)}
								deltaOn={deltaOn}
								a={a}
								b={b}
								unanswered={props.unanswered}
								isCompact={isCompact}
								{...(part.wave === undefined ? {} : { wave: part.wave })}
								{...(rows.some(({ id }) => id === shown) ? { shown } : {})}
								{...(conversation ? { conversation } : {})}
								onPair={props.onPair}
							/>
						</Fragment>
					);
				})}
				{props.heldBack && props.heldBack.length > 0 && (
					<HeldBackBand conversations={props.heldBack} />
				)}
			</div>
			<SidewaysBar of={list} />
		</section>
	);
}

/** What the cases' list holds in turn: a band, or a case's grid with the pairs of one wave. */
type Banded =
	| { band: ReactNode }
	| { grid: [string, PairRow[]]; wave?: number };

/** A pair's place in its version's round: `p12` → 12. */
const placeOfPair = ({ id }: { id: string }) => Number(id.slice(1)) || 0;

/**
 * The cases in the pick's order, under a band a wave: the quick look's band over each conversation's first case with its
 * one pair, then each wave's over its conversations' cases with their other pairs; the waves a stop or a quick look left
 * folded under one band, their pairs hollow there, never listed (prototype WaveBand).
 */
function bandedOf(
	round: RoundView,
	pairs: readonly PairRow[],
	cases: readonly CaseSummary[],
	byCase: readonly [string, PairRow[]][],
	version: string,
): Banded[] {
	const kept = new Map(byCase);
	// the quick look's pair of each of its cases: its first draw, the lowest place
	const quick = new Set(round.waves.find(({ wave }) => wave === 0)?.cases);
	const quickPairOf = new Map<string, string>();
	for (const pair of [...pairs].sort(
		(one, other) => placeOfPair(other) - placeOfPair(one),
	))
		if (quick.has(pair.case)) quickPairOf.set(pair.case, pair.id);
	const placed = new Set<string>();
	const parts: Banded[] = [];
	for (const wave of round.waves) {
		if (wave.state === "not replayed") continue;
		parts.push({
			band: <WaveBand key={`wave ${wave.wave}`} wave={wave} round={round} />,
		});
		for (const name of wave.cases) {
			const rows = (kept.get(name) ?? []).filter(
				({ id }) => (id === quickPairOf.get(name)) === (wave.wave === 0),
			);
			if (wave.wave !== 0) placed.add(name);
			if (rows.length) parts.push({ grid: [name, rows], wave: wave.wave });
		}
	}
	const left = round.waves.filter(({ state }) => state === "not replayed");
	if (left.length) {
		const labelOf = new Map(cases.map((each) => [each.case, each.label]));
		const conversations = left.flatMap((wave) =>
			wave.conversations.map((conversation) => {
				const its = cases.filter(
					(each) =>
						wave.cases.includes(each.case) &&
						(each.conversation ?? each.case) === conversation.key,
				);
				return {
					key: conversation.key,
					label: conversation.label ?? conversation.key,
					cases: its.map((each) => ({
						case: each.case,
						label: labelOf.get(each.case) ?? each.case,
					})),
				};
			}),
		);
		for (const wave of left) for (const name of wave.cases) placed.add(name);
		parts.push({
			band: (
				<NotReplayedBand
					key="not replayed"
					waves={left}
					round={round}
					version={version}
					conversations={conversations}
				/>
			),
		});
	}
	// a case no wave names (judged before waves): after the bands, as it is
	for (const [name, rows] of byCase)
		if (!placed.has(name) && !round.waves.some((w) => w.cases.includes(name)))
			parts.push({ grid: [name, rows] });
	return parts;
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
 * with them, by their bar, the keyboard or a sideways wheel over it. Where a name would take more than three lines, the
 * numbers the results give them; the name and the question in the tooltip.
 */
function CasesBand(props: {
	box: RefObject<HTMLDivElement | null>;
	list: RefObject<HTMLDivElement | null>;
	readings: readonly string[];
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
						<small title="Each answer: the first version's, then the second's">
							{sidesWordsOf(props.a, props.b)}
						</small>
					</span>
					{props.readings.map((reading, at) => (
						<span key={reading}>
							<CriterionName
								name={reading}
								asked={props.questions.get(reading)}
								n={at + 1}
								numberIs={props.isNumbered ? "alone" : "told"}
							/>
						</span>
					))}
					<span
						className="delta"
						title={
							deltaOn === undefined
								? undefined
								: `${props.b} against ${props.a} on ${identifierOf(deltaOn)}, what the cases go by: above 0 better, below 0 worse.`
						}
					>
						{deltaOn !== undefined && "Δ"}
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
