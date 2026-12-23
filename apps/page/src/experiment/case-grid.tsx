// One case, a grid of its own: on its head's first line its name and its paired difference, on its second its business
// case (`CaseLabel`); under it its pairs, each answer under
// the criterion's name in the one band over all the cases (`CasesBand`). Every case is on the same tracks, so they line up
// down the page. A cell says how
// far it is: an outline, not replayed; plain, not judged; then its answer. A row opens its pair.
import {
	type CaseSummary,
	deltaWords,
	type PairReadingSummary,
	type PairRow,
} from "@graph-bench/contracts";
import { memo } from "react";
import { UnderscoreBreaks } from "../lib/word-breaks";
import { deltaOf } from "./case-filters";
import { CaseLabel, type ConversationHeading } from "./case-label";
import { identifierOf } from "./criterion-name";
import { pairAnswerOf } from "./pair-answer";

/** A case whose own samples spread: a mark beside its name. */
const Unstable = ({ spread }: Pick<CaseSummary, "spread">) => (
	<span
		className="xp-unstable"
		role="img"
		aria-label="unstable"
		title={`Unstable: its replays got very different answers${spread.reading ? ` on ${identifierOf(spread.reading)}` : ""}. One replay alone is not reliable.`}
	>
		±
	</span>
);

function Delta({
	summary,
	on,
	b,
}: {
	summary?: CaseSummary;
	on?: string;
	b: string;
}) {
	const delta = on === undefined ? undefined : deltaOf(summary, on);
	if (on === undefined || delta === undefined) return null;
	return (
		<span
			className={delta > 0 ? "xp-ok" : delta < 0 ? "xp-err" : undefined}
			title={`${b} against the original on ${identifierOf(on)}, in this case: above 0 better, below 0 worse.`}
		>
			Δ {deltaWords(delta)}
		</span>
	);
}

/** What a pair with no answer yet says: its judges not asked, asked, or asked and its line stopped with nobody judging. */
export type Unanswered =
	| "not judged yet"
	| "with the judges"
	| "waiting to be judged";

/** D2-4: a stopped line's pairs are with no judge, they wait to be judged. */
export const unansweredOf = ({
	isAsked,
	isHalted,
}: {
	isAsked: boolean;
	isHalted: boolean;
}): Unanswered =>
	!isAsked
		? "not judged yet"
		: isHalted
			? "waiting to be judged"
			: "with the judges";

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
	if (row.toReplay)
		return (
			<span className="ab out to-come" title="Not replayed yet">
				{!props.isCompact && "not replayed yet"}
			</span>
		);
	if (reading.pending) {
		return (
			<span className="ab to-come" title={props.unanswered}>
				{!props.isCompact && props.unanswered}
			</span>
		);
	}
	const { words, short, lean, isSplit, title } = pairAnswerOf(reading, a, b);
	return (
		<span
			className={`ab ${lean}${isSplit ? " xp-split" : ""}`}
			title={props.isCompact ? `${words}\n${title}` : title}
		>
			{props.isCompact ? short : words}
		</span>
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
	/** The pair open, when it is one of these. */
	shown?: string;
	/** The conversation it is a turn of, for its label's tip. */
	conversation?: Pick<ConversationHeading, "key" | "turns">;
	onPair: (pair: string) => void;
}) {
	const { name, rows, summary, a, b } = props;
	const firstPair = rows.find((row) => !row.toReplay)?.id;
	return (
		<section
			className="xp-case"
			aria-label={name}
			data-component="CaseGrid"
			data-case={name}
		>
			<div className="xp-case-head">
				<span className="pid">
					<code>
						<UnderscoreBreaks name={name} />
					</code>
					{summary?.unstable && <Unstable spread={summary.spread} />}
				</span>
				<span className="delta">
					<Delta summary={summary} on={props.deltaOn} b={b} />
				</span>
				<CaseLabel
					name={name}
					{...(summary ? { summary } : {})}
					{...(props.conversation ? { conversation: props.conversation } : {})}
					{...(firstPair ? { firstPair } : {})}
					onOpen={props.onPair}
				/>
			</div>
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
					{row.readings.map((reading) => (
						<Cell
							key={reading.reading}
							{...{ row, reading, a, b }}
							unanswered={props.unanswered}
							isCompact={props.isCompact}
						/>
					))}
				</button>
			))}
		</section>
	);
});
