// One case, a grid of its own: on its head's first line its name and its paired difference, on its second its business
// case (`CaseLabel`); under it its pairs, each answer under
// the criterion's name in the one band over all the cases (`CasesBand`). Every case is on the same tracks, so they line up
// down the page. A cell says how
// far it is: an outline, not replayed; plain, not judged; then its answer. A row opens its pair.
import {
	type CaseSummary,
	deltaWords,
	disagreedPicksOf,
	type PairReadingSummary,
	type PairRow,
} from "@graph-bench/contracts";
import { memo } from "react";
import { NoiseTip } from "../lib/noise-tip";
import { UnderscoreBreaks } from "../lib/word-breaks";
import { deltaOf } from "./case-filters";
import { CaseLabel, type ConversationHeading } from "./case-label";
import { identifierOf } from "./criterion-name";
import { pairAnswerOf } from "./pair-answer";

/** A case whose own samples spread: a mark beside its name, its tip saying why. */
const Unstable = ({ spread }: Pick<CaseSummary, "spread">) => (
	<NoiseTip
		className="xp-unstable"
		label="unstable: its replays answered very differently"
		tip={{
			title: "± unstable",
			says: [
				`Its replays got very different answers${spread.reading ? ` on ${identifierOf(spread.reading)}` : ""}. One replay alone is not reliable.`,
			],
		}}
	>
		±
	</NoiseTip>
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
		<NoiseTip
			className={delta > 0 ? "xp-ok" : delta < 0 ? "xp-err" : undefined}
			tip={{
				title: `Δ ${deltaWords(delta)}`,
				says: [
					`How much better ${b} is than the original on ${identifierOf(on)}, in this case: −1 to +1, above 0 better, below 0 worse.`,
				],
			}}
		>
			Δ {deltaWords(delta)}
		</NoiseTip>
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

/** The split cell's halves: one judgment's pick each, the mark alone where cells are narrow (§4.1 item 7). */
const PICK_HALVES: Record<"a" | "b" | "t", string> = { a: "▼", b: "▲", t: "=" };

function SplitHalves({
	picks,
	a,
	b,
}: {
	picks: readonly [string, string];
	a: string;
	b: string;
}) {
	return picks.map((pick) => {
		const side = pick === b ? "b" : pick === a ? "a" : "t";
		return (
			<span key={pick} className={`half ${side}`}>
				{PICK_HALVES[side]}
				<span className="half-name"> {side === "t" ? "tie" : pick}</span>
			</span>
		);
	});
}

/** `+50`: a split pair counted as the average of its two picks, on −100…+100. */
const averageWords = (bShare: number) => {
	const value = Math.round((2 * bShare - 1) * 100);
	return value > 0 ? `+${value}` : String(value).replace(/^-/, "−");
};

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
	// how far it is (T50), each at its final size: hollow until replayed, never the version's answer before it has one
	if (row.toReplay)
		return (
			<NoiseTip
				isInRow
				className="ab out to-come"
				label="not replayed yet"
				tip={{
					title: "not replayed yet",
					says: [
						"Hollow: the cell at its final size, no answer yet. Its wave is replayed only if better is still in reach.",
					],
				}}
			/>
		);
	if (reading.pending) {
		const words = props.unanswered;
		return (
			<NoiseTip
				isInRow
				className="ab to-come"
				label={words}
				tip={{ title: words, says: [TO_COME_SAYS[words]] }}
			>
				{!props.isCompact && words}
			</NoiseTip>
		);
	}
	const { words, short, lean, isSplit, title } = pairAnswerOf(reading, a, b);
	const picks = isSplit ? disagreedPicksOf(reading, a, b) : undefined;
	if (picks) {
		const disagreed = `judgments disagreed: ${picks.join(" and ")}`;
		return (
			<NoiseTip
				isInRow
				className={`ab ${lean} xp-split`}
				label={disagreed}
				tip={{
					title: identifierOf(reading.reading),
					says: [
						`the two judgments disagreed: ${picks.join(" and ")} (the judge changed its pick when the outputs were swapped) · counted as their average, ${averageWords(reading.bShare ?? 0.5)}`,
					],
				}}
			>
				<SplitHalves picks={picks} a={a} b={b} />
			</NoiseTip>
		);
	}
	return (
		<span
			className={`ab ${lean}`}
			title={props.isCompact ? `${words}\n${title}` : title}
		>
			{props.isCompact ? short : words}
		</span>
	);
}

/** A pair replayed and not answered yet: with the judges, or waiting for them to be asked. */
const TO_COME_SAYS: Record<Unanswered, string> = {
	"with the judges":
		"with the judges: its answers come in as the judges write them.",
	"not judged yet":
		"not judged yet: its judges are asked once the wave's replays are in.",
	"waiting to be judged":
		"waiting to be judged: its line stopped, so no judge is reading it now.",
};

/** A pair with the judges on every question: one hollow box over its cells, "with the judges" (§4.1 item 8). */
function ToComeBox(props: { unanswered: Unanswered; questions: number }) {
	const words = props.unanswered;
	return (
		<NoiseTip
			isInRow
			className="ab to-come pend"
			style={{ gridColumn: `span ${props.questions}` }}
			label={words}
			tip={{ title: words, says: [TO_COME_SAYS[words]] }}
		>
			{words}
		</NoiseTip>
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
	/** The wave these of its pairs were replayed in, under that wave's band: a quick look's case shows again in its wave. */
	wave?: number;
}) {
	const { name, rows, summary, a, b } = props;
	const firstPair = rows.find((row) => !row.toReplay)?.id;
	return (
		<section
			className="xp-case"
			aria-label={name}
			data-component="CaseGrid"
			data-case={name}
			data-wave={props.wave}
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
					{!row.toReplay &&
					row.readings.length > 1 &&
					row.readings.every(({ pending }) => pending) ? (
						<ToComeBox
							unanswered={props.unanswered}
							questions={row.readings.length}
						/>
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
