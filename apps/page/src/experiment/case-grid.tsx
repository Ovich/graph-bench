// One case, a grid of its own: whose conversation it is of; its name and its paired difference on one line, what was said
// there under it; then its pairs, each answer under
// the criterion's name in the one band over all the cases (`CasesBand`). Every case is on the same tracks, so they line up
// down the page. A cell says how
// far it is: an outline, not replayed; plain, not judged; then its answer. A row opens its pair.
import {
	type CaseRecorded,
	type CaseSummary,
	NOT_JUDGED,
	type PairReadingSummary,
	type PairRow,
	type UntriedCase,
} from "@graph-bench/contracts";
import { memo } from "react";
import { Explained } from "../lib/explained";
import { UnderscoreBreaks } from "../lib/underscore-breaks";
import { deltaOf, deltaWords } from "./case-filters";
import { CaseConversation, CaseSaid } from "./case-recorded";
import { DISAGREED_TIP, deltaTipOf, UNSTABLE_TIP } from "./mark-tips";
import { pairAnswerOf, replaysAnswerOf } from "./pair-answer";
import { Tag } from "./verdict-parts";

/** A case whose own samples spread: a mark beside its name, its tip saying why. */
const Unstable = () => (
	<Explained className="xp-unstable" label="unstable" says={UNSTABLE_TIP}>
		±
	</Explained>
);

function Delta({
	summary,
	on,
	a,
	b,
}: {
	summary?: CaseSummary;
	on?: string;
	a: string;
	b: string;
}) {
	const delta = on === undefined ? undefined : deltaOf(summary, on);
	if (on === undefined || delta === undefined) return null;
	return (
		<Explained says={deltaTipOf(a, b, on)}>
			<span className={delta > 0 ? "xp-ok" : delta < 0 ? "xp-err" : undefined}>
				Δ {deltaWords(delta)}
			</span>
		</Explained>
	);
}

/** What a pair with no answer yet says: nobody at work on it, on its way to its judges or with them, or asked and its
 * line stopped with nobody judging. */
export type Unanswered =
	| "not judged yet"
	| typeof NOT_JUDGED
	| "with the judges"
	| "waiting to be judged";

/** D2-4: a stopped line's pairs are with no judge, they wait to be judged. */
export const unansweredOf = ({
	isAsked,
	isJudged,
	isHalted,
	isJudging,
}: {
	isAsked: boolean;
	/** Every judge file of it is answered. */
	isJudged?: boolean;
	isHalted: boolean;
	/** A line of its version waits for its judges. */
	isJudging: boolean;
}): Unanswered => {
	if (isHalted) return isAsked ? "waiting to be judged" : "not judged yet";
	if (isJudging || (isAsked && !isJudged)) return "with the judges";
	return isJudged ? NOT_JUDGED : "not judged yet";
};

/** A pair the comparison read has none of: judged since, on questions changed. */
export const ON_LATER_RUBRIC = "judged on the later rubric";

/** A pair with none of its questions answered: one cell over them all. */
const PairToCome = ({
	row,
	unanswered,
}: {
	row: PairRow;
	unanswered: Unanswered;
}) =>
	row.onLaterRubric ? (
		<span className="ab out to-come">{ON_LATER_RUBRIC}</span>
	) : row.toReplay ? (
		<span className="ab out to-come" title="Not replayed yet">
			not replayed yet
		</span>
	) : row.readings.length === 0 ? (
		<span className="ab out to-come">in, {NOT_JUDGED}</span>
	) : (
		<span className="ab to-come" title={unanswered}>
			{unanswered}
		</span>
	);

const isToCome = ({ toReplay, readings }: PairRow) =>
	toReplay || readings.every(({ pending }) => pending);

function Cell(props: {
	row: PairRow;
	reading: PairReadingSummary;
	a: string;
	b: string;
	unanswered: Unanswered;
	/** Too narrow for its words: its answer short, the words in its tooltip. */
	isCompact: boolean;
}) {
	const { row, reading, a, b } = props;
	// how far it is, in words where they fit (T50): never the version's answer before it has one
	if (reading.pending) {
		return (
			<span className="ab to-come" title={props.unanswered}>
				{!props.isCompact && props.unanswered}
			</span>
		);
	}
	const { words, short, lean, isSplit, title } = row.replays
		? replaysAnswerOf(reading, row.replays)
		: pairAnswerOf(reading, a, b);
	const said = lean === "differs" ? `differs: ${words}` : words;
	const told = props.isCompact ? `${words}\n${title}` : title;
	// the dashed outline says what it means in its own tip, with what the pair answered
	if (isSplit)
		return (
			<Explained
				isInControl
				isToldFirst
				className={`ab ${lean} xp-split`}
				says={<span className="tip-lines">{`${told}\n${DISAGREED_TIP}`}</span>}
			>
				{props.isCompact ? short : said}
			</Explained>
		);
	return (
		<span className={`ab ${lean}`} title={told}>
			{props.isCompact ? short : said}
		</span>
	);
}

/** A case a version was not tried on: one line, nothing to press. */
export function UntriedCaseRow(props: {
	name: string;
	recorded?: CaseRecorded | undefined;
	/** `not tried by v3`, `not replayed yet`. */
	not: string;
	/** What the original has there. */
	original?: UntriedCase["original"];
}) {
	const { name, recorded, not, original } = props;
	const whose = recorded?.title ?? (recorded && `“${recorded.opens}”`);
	return (
		<div
			className="xp-case untried"
			data-component="UntriedCase"
			data-case={name}
		>
			<div className="prow">
				<span className="pid">
					<code>
						<UnderscoreBreaks name={name} />
					</code>
				</span>
				<span className="untried-words">
					<span title={whose}>{whose}</span>
					{original && <span>the original: {original}</span>}
					<span>{not}</span>
				</span>
			</div>
		</div>
	);
}

export const CaseGrid = memo(function CaseGrid(props: {
	name: string;
	rows: readonly PairRow[];
	summary?: CaseSummary;
	/** The criterion its paired difference is on. */
	deltaOn?: string;
	a: string;
	b: string;
	unanswered: Unanswered;
	isCompact: boolean;
	/** The line at work runs it (runs-cases-waves#D33). */
	isInRound: boolean;
	/** What the right answer is there is unclear, its file says. */
	isDisputed: boolean;
	/** The pair open, when it is one of these. */
	shown?: string;
	onPair: (pair: string) => void;
}) {
	const { name, rows, summary, a, b } = props;
	const recorded = summary?.recorded;
	return (
		<section
			className={props.isInRound ? "xp-case in-round" : "xp-case"}
			aria-label={name}
			data-component="CaseGrid"
			data-case={name}
		>
			{recorded && (
				<CaseConversation recorded={recorded} isToReplay={!rows.length} />
			)}
			{(rows.length > 0 || !recorded) && (
				<div className="xp-case-head">
					<span className="pid">
						<code>
							<UnderscoreBreaks name={name} />
						</code>
						<span className="xp-unstable-room">
							{summary?.unstable && <Unstable />}
						</span>
						{summary?.picked && <Tag>picked</Tag>}
						{props.isDisputed && (
							<Tag
								tone="wait"
								title="It is unclear what the right answer is here"
							>
								disputed
							</Tag>
						)}
					</span>
					{props.isInRound && <span className="round-word">in this round</span>}
					<span className="delta">
						<Delta summary={summary} on={props.deltaOn} a={a} b={b} />
					</span>
				</div>
			)}
			{recorded && (
				<CaseSaid
					recorded={recorded}
					onPress={() => rows[0] && props.onPair(rows[0].id)}
				/>
			)}
			{rows.map((row) => (
				<button
					type="button"
					className="prow"
					key={row.id}
					aria-pressed={row.id === props.shown}
					data-pair={row.id}
					onClick={() => props.onPair(row.id)}
				>
					<span className="pid">{row.replays?.join(" · ") ?? row.id}</span>
					{isToCome(row) ? (
						<PairToCome row={row} unanswered={props.unanswered} />
					) : (
						row.readings.map((reading) => (
							<Cell
								key={reading.reading}
								{...{ row, reading, a, b }}
								unanswered={props.unanswered}
								isCompact={props.isCompact}
							/>
						))
					)}
				</button>
			))}
		</section>
	);
});
