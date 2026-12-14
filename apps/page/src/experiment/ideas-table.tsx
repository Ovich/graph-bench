// Every idea of the experiment on one line: where it stands, how many of its tries passed each check and how long its
// replies were, each against the original context on the recorded calls the idea itself was tried on. The page's one way
// to move between ideas; a column's name sorts by it. The original context is the last line and stays in sight.
import { type CSSProperties, Fragment, useMemo } from "react";
import { countOf } from "../lib/amount-words";
import { useWidth } from "../lib/clock";
import { ColumnDollars, decimalsOf } from "../lib/column-dollars";
import { distinctTitles } from "../lib/distinct-titles";
import { Key, ToolRow, useToolList } from "../lib/tool-page";
import { originalCallsWordsOf } from "./experiment-words";
import {
	SentAt,
	STANDING_WORDS,
	StandingChip,
	sentCharsOf,
} from "./idea-parts";
import {
	areOneWord,
	type ExperimentRows,
	type IdeaRow,
	lengthsAgainstOriginal,
	medianOf,
	type RepliesFirst,
	type SortBy,
	tallyOf,
} from "./idea-rows";
import { CheckFigures, LengthMark, ratioWords } from "./marks";
import { pausesOf, workSpanWordsOf } from "./pauses";

/** With more checks than this each one is given less of the line. */
const MANY_CHECKS = 3;
/** One character of a title, on average. */
const TITLE_CHAR = 6.9;

/** A sort in words: the figure it goes by is not always the one the column shows largest. */
const SORTED_BY = (sort: SortBy): string => {
	if (sort.startsWith("check:"))
		return `${sort.slice("check:".length)}: the share that passed less the original's on the same calls, the largest gain first`;
	switch (sort) {
		case "length":
			return "reply length against the original's on the same calls, the shortest first";
		case "tries":
			return "tries, the most first";
		case "cost":
			return "cost, the most first";
		default:
			return "";
	}
};

export function IdeasTable(props: {
	rows: ExperimentRows;
	shown: IdeaRow[];
	opened?: string;
	/** When the person last had this page before them; rows sent since are marked. */
	lookedAt?: string;
	sort: SortBy;
	onSort: (by: SortBy) => void;
	onOpen: (row: IdeaRow | undefined, first?: RepliesFirst) => void;
}) {
	const { rows, shown } = props;
	const { ref: scroller } = useToolList({
		rowCount: shown.length,
		opened: props.opened,
	});
	const { ref: titleHead, width: titleWidth } = useWidth<HTMLSpanElement>();
	const words = useMemo(
		() =>
			areOneWord(
				[...rows.ideas, ...(rows.original ? [rows.original] : [])].flatMap(
					(row) => row.rounds,
				),
			),
		[rows],
	);
	const decimals = decimalsOf(shown.map((row) => row.cost));
	const sent = sentCharsOf(shown);
	const { checks } = rows;
	const titles = distinctTitles(
		shown.map((row) => row.title),
		Math.floor(titleWidth / TITLE_CHAR),
	);
	// in the order they were sent only: under another, two rows beside each other were not sent one after the other
	const pauses =
		props.sort === "standing" ? pausesOf(shown) : new Map<string, number>();
	const isNew = (row: IdeaRow) =>
		row.idea !== undefined &&
		props.lookedAt !== undefined &&
		row.at > props.lookedAt;
	const standings = new Set(shown.map((row) => row.idea?.standing));
	const head = (by: SortBy, name: string, title: string) => (
		<button
			type="button"
			className={props.sort === by ? "sorth on" : "sorth"}
			aria-pressed={props.sort === by}
			title={title}
			onClick={() => props.onSort(props.sort === by ? "standing" : by)}
		>
			{name}
			{props.sort === by && <i aria-hidden="true"> ↓</i>}
		</button>
	);
	return (
		<>
			<Key parts={[]} keep>
				{props.sort !== "standing" && (
					<span className="sortedby" data-testid="sorted-by">
						sorted by {SORTED_BY(props.sort)}
					</span>
				)}
				{checks.length > 0 && (
					<>
						<span className="k-lines">
							<i className="k-own" />
							this idea's share, as wide as one try
						</span>
						<span className="k-lines">
							<i className="k-from" />
							the original context's
						</span>
					</>
				)}
				{checks.length === 0 && !words && (
					<span>
						<i className="k-try" />
						one reply, its length from 0 to twice the original's
					</span>
				)}
				{standings.has("next") && (
					<span>
						<em className="xchip next">next</em> {STANDING_WORDS.next}
					</span>
				)}
				{shown.some(isNew) && (
					<span>
						<i className="k-new" />
						sent since you last looked
					</span>
				)}
			</Key>
			<div
				className={`dt-pane list ideas-list${checks.length ? "" : " ungraded"}${words ? " words" : ""}${checks.length > MANY_CHECKS ? " many" : ""}`}
				style={
					{
						"--checks": Math.max(1, checks.length),
						"--sent": `${sentWidth(sent.whole)}px`,
						"--sent-narrow": `${sentWidth(sent.narrow)}px`,
						"--standing": `${standingWidthOf(shown)}px`,
						"--figure": `${figureWidthOf(shown, checks)}px`,
						"--cost": `${Math.ceil((decimals + 3) * 7.6)}px`,
					} as CSSProperties
				}
				ref={scroller}
				data-testid="ideas-table"
				data-component="experiment-ideas"
			>
				<div className="dt-head">
					<span />
					<span ref={titleHead}>idea</span>
					{checks.map((check) => (
						<span key={check}>
							{head(
								`check:${check}`,
								check,
								`sort by ${check}: the idea's share less the original's, on the same calls`,
							)}
						</span>
					))}
					{checks.length === 0 && !words && <span />}
					{words ? (
						<span className="col-len">replies</span>
					) : (
						<span className="r col-len">
							{head(
								"length",
								"reply",
								"reply length, as a multiple of the original context's on the same calls; press to sort, the shortest first",
							)}
						</span>
					)}
					<span className="r col-tries">
						{head(
							"tries",
							"tries",
							"tries, and on how many recorded calls; press to sort",
						)}
					</span>
					<span className="r col-cost">
						{head("cost", "cost", "press to sort")}
					</span>
					<span className="r">
						{head(
							"standing",
							"sent",
							"by when the newest round started, the newest first; what waits for you, then what was kept, before the rest",
						)}
					</span>
				</div>
				<div className="dt-list">
					{shown.map((row, index) => (
						<Fragment key={row.key}>
							{pauses.has(row.key) && (
								<div
									className="idle"
									data-testid="idle"
									title="between the starts of their newest rounds"
								>
									{workSpanWordsOf(pauses.get(row.key) ?? 0)}
								</div>
							)}
							<IdeaLine
								row={row}
								title={titles[index] ?? row.title}
								checks={checks}
								words={words}
								decimals={decimals}
								callCount={rows.callCount}
								isNew={isNew(row)}
								open={row.key === props.opened}
								onOpen={(first) => props.onOpen(row, first)}
								onToggle={() =>
									props.onOpen(row.key === props.opened ? undefined : row)
								}
							/>
						</Fragment>
					))}
				</div>
				{shown.length === 0 && <div className="dt-none">No idea matches.</div>}
			</div>
		</>
	);
}

/** A time's characters in pixels, its head with the arrow at least. */
const sentWidth = (chars: number) => Math.max(40, Math.ceil(chars * 6.6 + 2));

/** What the standings shown take and no more: with none, the names have the room. */
function standingWidthOf(rows: IdeaRow[]): number {
	const longest = Math.max(
		0,
		...rows.map(
			({ idea, verdict }) => (idea ?? verdict)?.standing?.length ?? 0,
		),
	);
	return longest && Math.ceil(longest * 6.2 + 18);
}

/** A check's own figures, for a list with no room for more. */
const figureWidthOf = (rows: IdeaRow[], checks: string[]): number =>
	Math.max(
		44,
		...rows.flatMap(({ counts }) =>
			checks.map((check) => (counts.get(check) ?? []).join("/").length * 7 + 4),
		),
	);

function IdeaLine(props: {
	row: IdeaRow;
	title: string;
	checks: string[];
	words: boolean;
	decimals: number;
	callCount: number;
	isNew: boolean;
	open: boolean;
	onOpen: (first: RepliesFirst) => void;
	onToggle: () => void;
}) {
	const { row, checks } = props;
	const { idea } = row;
	const spoken = idea ?? row.verdict;
	const lengths = lengthsAgainstOriginal(row.lanes);
	const tally = props.words ? tallyOf(row.rounds) : [];
	const { lost } = row;
	// the marks of each try are what a count can open onto
	const marked = row.rounds.some((round) => round.notPassed);
	return (
		<ToolRow
			className={`dt-row idea-row${props.open ? " open" : ""}${idea ? "" : " original"}${props.isNew ? " new" : ""}`}
			address={`v:${row.key}`}
			expanded={props.open}
			testId="idea-row"
			component="experiment-idea-row"
			attributes={{
				"data-idea": row.key,
				"data-variants": row.variants.join(" "),
				"data-open-key": row.key,
			}}
			onOpen={props.onToggle}
		>
			<span className="idea-standing">
				{spoken && <StandingChip idea={spoken} />}
			</span>
			<span className="idea-title" title={row.title}>
				<span>{props.title}</span>
				{lost > 0 && idea && (
					<button
						type="button"
						className="lost"
						title={`open the ${lost} with no reply`}
						onClick={() => props.onOpen({ kind: "lost" })}
					>
						{lost} no reply
					</button>
				)}
				{!idea && (
					<em title="an idea is compared with the original on its own calls only, never with these totals">
						{originalCallsWordsOf(row.lanes.length, props.callCount)}
					</em>
				)}
			</span>
			{checks.map((check) => (
				<CheckFigures
					key={check}
					check={check}
					count={row.counts.get(check)}
					original={idea ? row.originalCounts.get(check) : undefined}
					on={
						idea && row.leftOut
							? `on the ${countOf(row.lanes.length - row.leftOut, "call")} where both have a reply; ${row.leftOut} left out`
							: undefined
					}
					onFailed={
						marked ? () => props.onOpen({ kind: "check", check }) : undefined
					}
					line
				/>
			))}
			{checks.length === 0 && !props.words && (
				<LengthMark
					lengths={lengths}
					words={`${countOf(lengths.length, "reply", "replies")}, each against the original context's median on the same call`}
				/>
			)}
			{props.words ? (
				<span
					className="col-len tally"
					title={tally.map(([word, n]) => `${word} ${n}`).join(", ")}
				>
					{tally.slice(0, 2).map(([word, n]) => (
						<span key={word}>
							{word} <b>{n}</b>
						</span>
					))}
					{tally.length > 2 && (
						<span>+{countOf(tally.length - 2, "answer")}</span>
					)}
				</span>
			) : (
				<span className="r col-len">
					{idea && lengths.length > 0 ? ratioWords(medianOf(lengths)) : ""}
				</span>
			)}
			<span className="r col-tries">
				{row.tryCount} <small>on {row.lanes.length}</small>
			</span>
			<span className="r col-cost">
				<ColumnDollars dollars={row.cost} decimals={props.decimals} />
			</span>
			<SentAt at={row.at} rounds={row.rounds} />
		</ToolRow>
	);
}
