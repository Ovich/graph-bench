// What a comparison says, question by question: the result in a word, the cases that got worse, stayed the same or got
// better, the score and its confidence interval; a number opens the cases behind it. Every question is there from the first
// replay on: the numbers count up, the rest waits until all its answers are in. What you finally see comes first, then what
// is being improved, then what must not get worse. Where the panel has less room than the grid whole needs (1536 wide: 610
// px, 574 with a pair open), the Confidence interval's words stand over its graph, and a name goes over lines at its
// pieces; with still less, a name's number stands for it; with the least, the graph goes without its header (D2-9):
// nothing cut, nothing sideways (T46). The Confidence interval is the main element, last and widest; its tip, never a
// legend, says how it reads (sequential-testing §4.1 item 3).
import {
	type ComparisonDetail,
	type ComparisonState,
	type CriterionVerdict,
	casesByWay,
	type RoundStop,
	type Way,
} from "@graph-bench/contracts";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { useWidth } from "../lib/clock";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { type CaseOrder, sameFilter } from "./case-filters";
import type { CaseChoice } from "./case-list";
import { CriterionName, identifierOf, pieceWidthOf } from "./criterion-name";
import {
	CriterionInterval,
	criterionTipOf,
	IntervalHead,
} from "./interval-graph";
import {
	groupsOf,
	isWhole,
	numbersOf,
	questionsOf,
	verdictsOf,
} from "./questions";
import { resultDetailsOf } from "./result-details";
import {
	besideWordsOf,
	figureOf,
	isTooFewOf,
	noResultWordsOf,
	questionResultOf,
	resultOf,
	scoreToldOf,
} from "./verdict-figures";

/** `3/3` as people read it: `3 of 3 replays`. */
const ofWords = (told: string) =>
	told.replace(/^(\d+)\/(\d+)$/, "$1 of $2 replays");

/** A number of a question's result, which opens the cases behind it; pressed again, every case. */
function Count(props: {
	way: Way;
	verdict: CriterionVerdict;
	detail: ComparisonDetail;
	choice: CaseChoice;
	onShow: () => void;
}) {
	const { way, verdict, detail, choice } = props;
	const on = verdict.reading;
	const went = casesByWay(detail.cases, on);
	const count = went[way].length;
	if (!went.better.length && !went.same.length && !went.worse.length)
		return null;
	if (!count) return <span className="xp-zero">0</span>;
	const filter = { went: way, on };
	const isShown = sameFilter(choice.filter, filter);
	const told =
		way === "worse" &&
		verdict.failsNow
			?.map(
				(each) =>
					`${each.case}: passed in ${ofWords(each.before)} before, ${ofWords(each.now)} now`,
			)
			.join("\n");
	return (
		<button
			type="button"
			className={`xp-count${way === "same" || !isWhole(verdict) ? " xp-faint" : told ? " xp-err" : ""}`}
			aria-pressed={isShown}
			aria-label={`${identifierOf(on)}: ${count} ${way}`}
			title={told || undefined}
			onClick={() => {
				if (isShown) return choice.onFilter({ all: true });
				choice.onFilter(filter, worstFirst(on));
				props.onShow();
			}}
		>
			{count}
		</button>
	);
}

const worstFirst = (reading: string): CaseOrder => ({
	by: { delta: reading },
	lowestFirst: true,
});

/** What a question reads against the version it was built on, where that is another word than against the original. */
export function besideOf(
	verdict: CriterionVerdict,
	beside: ComparisonState["beside"],
): string | undefined {
	const than = beside?.verdicts.find(
		({ reading }) => reading === verdict.reading,
	);
	if (!beside || !than || !isWhole(verdict) || !isWhole(than)) return undefined;
	return besideWordsOf(
		resultOf(verdict).word,
		resultOf(than).word,
		beside.version,
	);
}

/** How the grid stands in its room: whole; narrow, the interval's words under the score and a name over lines; numbered,
 * besides, a name's number in its place; tightest, besides, the small graph without its header (D2-9: it stays in the
 * others). */
type Form = "whole" | "narrow" | "numbered" | "tightest" | "phone";
const FORMS: readonly Form[] = ["whole", "narrow", "numbered", "tightest"];

/** A phone's width (sequential-testing §4.1 item 3): Criterion · Result · Confidence interval, the guards folded. */
const AT_PHONE_WIDTH = "(max-width: 640px)";
const PHONE_COLUMNS: ReadonlySet<string> = new Set([
	"criterion",
	"result",
	"interval",
]);
/** The interval's least at a phone's width: its graph alone on a guard's row. */
const INTERVAL_PHONE = 72;

const isAtPhoneWidth = () =>
	typeof matchMedia === "function" && matchMedia(AT_PHONE_WIDTH).matches;
const onWidthChange = (changed: () => void) => {
	if (typeof matchMedia !== "function") return () => {};
	const query = matchMedia(AT_PHONE_WIDTH);
	query.addEventListener("change", changed);
	return () => query.removeEventListener("change", changed);
};

/** Whether each version's guards are open at a phone's width, by `<experiment>/<version>`: kept while others are
 * browsed (‹ ›), for the page's life. */
const guardsOpen = new Map<string, boolean>();
const guardsWatchers = new Set<() => void>();
export function keepGuardsOpen(version: string, isOpen: boolean) {
	guardsOpen.set(version, isOpen);
	for (const redraw of guardsWatchers) redraw();
}
const onGuardsChange = (changed: () => void) => {
	guardsWatchers.add(changed);
	return () => guardsWatchers.delete(changed);
};

/** The folded guards in one line: `must not get worse: 2 no loss seen · 1 can't tell`, each word in its first order. */
export function guardsFoldWordsOf(words: readonly string[]): string {
	const counted = Map.groupBy(words, (word) => word);
	return `must not get worse: ${[...counted]
		.map(([word, all]) => `${all.length} ${word}`)
		.join(" · ")}`;
}

/** A name's number before it and its cell's room around it. */
const NAME_AROUND = 34;
/** The widest a result says, a question on too few cases in the CLI's words: its column holds room for it throughout. */
const WIDEST_RESULT = "can't tell · too few cases";
/** The "≠" mark's cell: its 18 px button and a mark cell's 5 px padding on each side. */
const BESIDE_MARK = 28;
/** The Confidence interval column, the widest, taking the rest (sequential-testing §4.1 item 3); narrow, its words over
 * its graph. */
const INTERVAL_LEAST = 200;
const INTERVAL_NARROW = 80;

export function criterionColumnsOf(
	{ detail, choice, onShow, onBeside, roundStop }: GridProps,
	form: Form,
): GridColumn<CriterionVerdict>[] {
	const isNarrow = form !== "whole";
	/** A name over lines at its pieces: narrow, and at a phone's width. */
	const isBroken = form === "narrow" || form === "phone";
	const { judges, cases, comparison, a, b } = detail;
	const questions = questionsOf(detail);
	const numberOf = numbersOf(detail.experiment.rubric.criteria);
	/** The main question: the first that is no guard (sequential-testing §8 decision 8), its row larger. */
	const mainQuestion = verdictsOf(detail).find(
		({ guardrail }) => guardrail === undefined,
	);
	/** Nothing of it before all its answers are in: half of them read as a result is worse than none. */
	const whole =
		(cell: (verdict: CriterionVerdict) => ReactNode) =>
		(verdict: CriterionVerdict) =>
			isWhole(verdict) && cell(verdict);
	const countOf = (way: Way) => (verdict: CriterionVerdict) => (
		<Count {...{ way, verdict, detail, choice, onShow }} />
	);
	/** SH3-10, V5-4: no result yet, in the CLI's words. */
	const noResultCell = (verdict: CriterionVerdict) => {
		const words = noResultWordsOf(verdict);
		return words && <span className="xp-faint">{words}</span>;
	};
	const resultCell = whole((verdict) => {
		// V5-4: too few cases once every answer is in, never while they come; a round's wave under `least` as well (§2.6)
		const noResult = noResultCell(verdict);
		if (noResult) return noResult;
		if (isTooFewOf(verdict))
			return <span className="xp-faint">can't tell · too few cases</span>;
		const { word, mark, tone } = questionResultOf(verdict, roundStop);
		return (
			<span
				className={tone === "plain" ? "xp-faint" : `xp-${tone}`}
				title={resultDetailsOf(
					verdict,
					judges?.[verdict.reading],
					comparison?.beside,
					detail.couldHide?.[verdict.reading],
				).join("\n")}
			>
				{`${mark} ${word}`}
			</span>
		);
	});
	return [
		{
			key: "criterion",
			head: "Criterion",
			isKey: true,
			stays: true,
			// never cut: a name is read whole on its line; narrow, over lines at its pieces, giving way before any number
			...(isBroken && {
				givesWay: 1,
				isTwoLines: true,
				least:
					Math.max(
						...verdictsOf(detail).map(({ reading }) => pieceWidthOf(reading)),
					) + NAME_AROUND,
			}),
			cell: ({ reading }) => (
				<CriterionName
					name={reading}
					asked={questions.get(reading)}
					n={numberOf(reading)}
					isBreakable={isBroken}
					numberIs={
						form === "numbered" || form === "tightest" ? "alone" : "before"
					}
				/>
			),
		},
		{
			key: "result",
			head: "Result",
			room: 116,
			// SH3-10, V5-4, V6-1: one not judged yet, or on too few cases, in the CLI's words; a result read on half its answers
			// still waits. Its cell holds room for the widest of them from the first replay on, so that nothing beside it
			// moves as they change
			cell: (verdict) => (
				<span className="xp-room" data-room={WIDEST_RESULT}>
					{verdict.standing === "not judged yet"
						? noResultCell(verdict)
						: resultCell(verdict)}
				</span>
			),
		},
		// as the graph reads: worse on the left
		{
			key: "worse",
			head: "Worse",
			title: "Cases that got worse",
			holds: "num",
			cell: countOf("worse"),
		},
		{
			key: "same",
			head: "Same",
			holds: "num",
			cell: countOf("same"),
		},
		{
			key: "better",
			head: "Better",
			title: "Cases that got better",
			holds: "num",
			cell: countOf("better"),
		},
		{
			key: "score",
			head: "Score",
			title:
				"A change from −100 to +100, 0 none: how much more often judges prefer this version than not, or its difference in grade or pass rate over how far it can move",
			holds: "num",
			room: 58,
			// a round's wave under `least`: no figure, as no interval and no mark (sequential-testing §2.6)
			cell: whole(
				(verdict) =>
					!(verdict.partial && isTooFewOf(verdict)) && (
						<span title={scoreToldOf(verdict, a, b)}>{figureOf(verdict)}</span>
					),
			),
		},
		{
			key: "interval",
			// D2-9: its header stays but in the tightest form
			...(form !== "tightest" && {
				head: <IntervalHead needed={mainQuestion?.needed} />,
			}),
			fills: true,
			least:
				form === "phone"
					? INTERVAL_PHONE
					: isNarrow
						? INTERVAL_NARROW
						: INTERVAL_LEAST,
			// the main question's row as tall from the first replay on as with its result: nothing moves when it comes
			cell: (verdict) => {
				const isMain = verdict.reading === mainQuestion?.reading;
				return (
					<span className={`interval-slot${isMain ? " main" : ""}`}>
						{whole(() => (
							<CriterionInterval
								verdict={verdict}
								isMain={isMain}
								isNarrow={isNarrow && form !== "phone"}
								conversations={detail.conversations}
								roundStop={roundStop}
								tip={criterionTipOf(verdict, cases, a, b, roundStop)}
								onCases={() => {
									choice.onFilter({ all: true }, worstFirst(verdict.reading));
									onShow();
								}}
							/>
						))(verdict)}
					</span>
				);
			},
		},
		{
			key: "beside",
			// D2-9: the button's room and the mark cell's padding: never cut
			holds: "mark",
			width: BESIDE_MARK,
			cell: (verdict) => {
				const told = besideOf(verdict, comparison?.beside);
				return (
					told && (
						<button
							type="button"
							className="xp-beside"
							title={told}
							aria-label={told}
							onClick={onBeside}
						>
							≠
						</button>
					)
				);
			},
		},
	];
}

interface GridProps {
	detail: ComparisonDetail;
	/** Which cases are listed under it. */
	choice: CaseChoice;
	/** The cases were chosen from here: they are brought into view. */
	onShow: () => void;
	/** The same version read against the one it was built on. */
	onBeside?: () => void;
	/** Its round stopped early: a wave's partial result can't tell rather than is not a verdict (sequential-testing §2.6). */
	roundStop?: RoundStop | undefined;
}

const isGuard = ({ guardrail }: CriterionVerdict) => guardrail !== undefined;

/** The guards folded at a phone's width into one line saying what they read; pressed, their rows under it. */
function GuardsFold(props: {
	guards: readonly CriterionVerdict[];
	roundStop: RoundStop | undefined;
	isOpen: boolean;
	onTurn: () => void;
}) {
	return (
		<button
			type="button"
			className="xp-guards-fold"
			aria-expanded={props.isOpen}
			onClick={props.onTurn}
		>
			{guardsFoldWordsOf(
				props.guards.map(
					(verdict) => questionResultOf(verdict, props.roundStop).word,
				),
			)}{" "}
			<span className="xp-faint">{props.isOpen ? "▴" : "▾"}</span>
		</button>
	);
}

export function CriterionGrid(props: GridProps) {
	const { ref, width } = useWidth<HTMLDivElement>();
	// the least each form is read in, as the grid measured it, for these names: the first form that fits stands; one not
	// measured yet is drawn to be (before the page is painted)
	const names = verdictsOf(props.detail)
		.map(({ reading }) => reading)
		.join("\n");
	const [least, setLeast] = useState<{
		names: string;
		of: Partial<Record<Form, number>>;
	}>({ names, of: {} });
	const measured = least.names === names ? least.of : {};
	const isPhone = useSyncExternalStore(
		onWidthChange,
		isAtPhoneWidth,
		isAtPhoneWidth,
	);
	const version = `${props.detail.experiment.n}/${props.detail.b}`;
	const isGuardsOpen = useSyncExternalStore(
		onGuardsChange,
		() => guardsOpen.get(version) ?? false,
		() => guardsOpen.get(version) ?? false,
	);
	const form: Form = isPhone
		? "phone"
		: (FORMS.find((each) => {
				const need = measured[each];
				return need === undefined || width === 0 || need <= width + 1;
			}) ?? "tightest");
	const columns = criterionColumnsOf(props, form);
	const groups = groupsOf(
		verdictsOf(props.detail),
		props.detail.experiment,
		({ reading }) => props.detail.firstAsked?.includes(reading) ?? false,
	);
	return (
		<div ref={ref} className={`xp-results ${form}`}>
			<DataGrid
				component="CriterionGrid"
				label="results by question"
				onLeast={(need) => {
					if (measured[form] !== need)
						setLeast({ names, of: { ...measured, [form]: need } });
				}}
				columns={
					isPhone
						? columns.filter(({ key }) => PHONE_COLUMNS.has(key))
						: columns
				}
				groups={
					isPhone
						? groups.map((group) =>
								group.rows.length && group.rows.every(isGuard)
									? {
											name: (
												<GuardsFold
													guards={group.rows}
													roundStop={props.roundStop}
													isOpen={isGuardsOpen}
													onTurn={() => keepGuardsOpen(version, !isGuardsOpen)}
												/>
											),
											rows: isGuardsOpen ? group.rows : [],
										}
									: group,
							)
						: groups
				}
				keyOf={({ reading }) => reading}
			/>
		</div>
	);
}
