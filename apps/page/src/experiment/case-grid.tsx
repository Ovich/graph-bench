// One case, a grid of its own: its name, how it went, the run it is taken from and its paired difference on one line, what
// it shows and what came in // there under it; then its pairs, each answer under
// the criterion's name in the one band over all the cases (`CasesBand`). Every case is on the same tracks, so they line up
// down the page. A cell says how
// far it is: an outline, not replayed; plain, not judged; then its answer. A row opens its pair.
import {
	type CaseRecorded,
	type CaseSummary,
	type CriterionGrader,
	caseDeltaWordsOf,
	type PairReadingSummary,
	type PairRow,
} from "@graph-bench/contracts";
import { memo, type ReactNode } from "react";
import { Explained } from "../lib/explained";
import { UnderscoreBreaks } from "../lib/underscore-breaks";
import { deltaOf } from "./case-filters";
import { CaseRun, CaseTold } from "./case-recorded";
import {
	DISAGREED_TIP,
	deltaTipOf,
	PICKED_TIP,
	UNSTABLE_TIP,
} from "./mark-tips";
import { pairAnswerOf, replaysAnswerOf } from "./pair-answer";
import type { PairStanding } from "./pair-standing";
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
	grader = "pairwise",
	a,
	b,
}: {
	summary?: CaseSummary;
	on?: string;
	grader?: CriterionGrader | undefined;
	a: string;
	b: string;
}) {
	const delta = on === undefined ? undefined : deltaOf(summary, on);
	if (on === undefined || delta === undefined) return null;
	return (
		<Explained says={deltaTipOf(a, b, on, grader)}>
			<span className={delta > 0 ? "xp-ok" : delta < 0 ? "xp-err" : "xp-mute"}>
				Δ {caseDeltaWordsOf(grader, delta)}
			</span>
		</Explained>
	);
}

/** A pair with none of its questions answered: one cell over them all. */
const PairToCome = ({ standing }: { standing: PairStanding }) => (
	<span className="ab out to-come" title={standing}>
		{standing}
	</span>
);

/** The original's replays as its rows name them: `1 · 2`, then the one left over, `3`. */
const twoByTwo = (replays: number): string[] =>
	Array.from({ length: Math.ceil(replays / 2) }, (_, at) => {
		const first = 2 * at + 1;
		return first < replays ? `${first} · ${first + 1}` : `${first}`;
	});

const isToCome = ({ toReplay, readings }: PairRow) =>
	toReplay || readings.every(({ pending }) => pending);

function Cell(props: {
	row: PairRow;
	reading: PairReadingSummary;
	a: string;
	b: string;
	standing: PairStanding;
}) {
	const { row, reading, a, b } = props;
	// how far it is (T50): never the version's answer before it has one
	if (reading.pending) {
		return (
			<span
				className="ab to-come"
				role="img"
				aria-label={props.standing}
				title={props.standing}
			>
				…
			</span>
		);
	}
	const answer = row.replays
		? replaysAnswerOf(reading, row.replays)
		: pairAnswerOf(reading, a, b);
	const { lean, isSplit, title, short } = answer;
	// a sign, its whole word to who does not see it; against which side is in the tooltip (F47)
	const words = lean === "differs" ? `differs: ${answer.words}` : answer.words;
	const said = (
		<span role="img" aria-label={words}>
			{short}
		</span>
	);
	// the dashed outline says what it means in its own tip, with what the pair answered
	if (isSplit)
		return (
			<Explained
				isInControl
				isToldFirst
				className={`ab ${lean} xp-split`}
				says={<span className="tip-lines">{`${title}\n${DISAGREED_TIP}`}</span>}
			>
				{said}
			</Explained>
		);
	return (
		<span className={`ab ${lean}`} title={title}>
			{said}
		</span>
	);
}

/** Its number down the list, to count them by. */
const Nth = ({ nth }: { nth: number }) => (
	<span className="case-nth">{nth}</span>
);

/** A case a version was not tried on, one no run fills yet, or a thread no case names: one line, nothing to press. */
export function UntriedCaseRow(props: {
	name: string;
	nth?: number;
	shows?: string | undefined;
	recorded?: CaseRecorded | undefined;
	run?: string | undefined;
	/** How it stands; not replayed unless told. */
	says?: ReactNode;
	isThread?: boolean;
}) {
	const { name, recorded, says = "not replayed, not judged" } = props;
	const told =
		props.shows ??
		recorded?.title ??
		(recorded ? `“${recorded.opens}”` : undefined);
	return (
		<div
			className="xp-case untried"
			data-component={props.isThread ? "UnnamedThread" : "UntriedCase"}
			data-case={props.isThread ? undefined : name}
		>
			<div className="prow">
				<span className="pid">
					{props.nth !== undefined && <Nth nth={props.nth} />}
					<code>
						<UnderscoreBreaks name={name} />
					</code>
				</span>
				<span className="untried-words">
					<span title={told}>{told}</span>
					<span>{says}</span>
					{props.run && <CaseRun run={props.run} />}
				</span>
			</div>
		</div>
	);
}

/** How high a case is, in px, by its lines and the 4 between them: the room it holds while it is out of sight and not
 * drawn, so that nothing under it moves once it is. */
const heightOf = (lines: { isTold: boolean; rows: number }): number =>
	28 + (lines.isTold ? 20 : 0) + lines.rows * 28 - 4;

export const CaseGrid = memo(function CaseGrid(props: {
	name: string;
	/** Its place in the list as it is shown, from 1. */
	nth: number;
	/** What it should show, by the experiment's file. */
	shows?: string | undefined;
	/** The run it is an input of. */
	run?: string | undefined;
	rows: readonly PairRow[];
	summary?: CaseSummary;
	/** The criterion its paired difference is on. */
	deltaOn?: string;
	deltaGrader?: CriterionGrader | undefined;
	a: string;
	b: string;
	/** How far each pair is until it is answered, by its id. */
	standings: ReadonlyMap<string, PairStanding>;
	/** The replays each pair is of, by its id. */
	places: ReadonlyMap<string, readonly number[]>;
	/** With no replay asked for yet, how many it will have. */
	replaysToCome?: number;
	/** The line at work runs it (runs-cases-waves#D33). */
	isInRound: boolean;
	/** What the right answer is there is unclear, its file says. */
	isDisputed: boolean;
	/** The pair open, when it is one of these. */
	shown?: string;
	onPair: (pair: string) => void;
}) {
	const { name, shows, rows, summary, a, b, replaysToCome = 0 } = props;
	const recorded = summary?.recorded;
	const isToReplay = recorded && !rows.length && !replaysToCome;
	return (
		<section
			className={props.isInRound ? "xp-case in-round" : "xp-case"}
			aria-label={name}
			data-component="CaseGrid"
			data-case={name}
			style={{
				containIntrinsicHeight: `auto ${heightOf({
					isTold: Boolean(recorded || shows),
					rows: rows.length || twoByTwo(replaysToCome).length,
				})}px`,
			}}
		>
			<div className="xp-case-head">
				<span className="pid">
					<Nth nth={props.nth} />
					<code>
						<UnderscoreBreaks name={name} />
					</code>
					{summary?.unstable && <Unstable />}
					{summary?.picked && (
						<Tag>
							<Explained says={PICKED_TIP}>picked</Explained>
						</Tag>
					)}
					{props.isDisputed && (
						<Tag tone="wait" title="It is unclear what is right here">
							disputed
						</Tag>
					)}
					{/* two replays of the same code: neither is an improvement on the other */}
					{summary?.goal && a !== b && (
						<span className={`case-went ${summary.goal}`}>{summary.goal}</span>
					)}
					{isToReplay && <span className="case-went">not replayed yet</span>}
					{props.run && <CaseRun run={props.run} />}
				</span>
				<span className="delta">
					<Delta
						summary={summary}
						on={props.deltaOn}
						grader={props.deltaGrader}
						a={a}
						b={b}
					/>
				</span>
			</div>
			<CaseTold
				shows={shows}
				recorded={recorded}
				onPress={rows[0] && (() => rows[0] && props.onPair(rows[0].id))}
			/>
			{twoByTwo(replaysToCome).map((replays) => (
				<div className="prow" key={replays}>
					<span className="pid">{replays}</span>
					<PairToCome standing="not replayed yet" />
				</div>
			))}
			{rows.map((row) => {
				const standing = props.standings.get(row.id) ?? "in, not judged";
				return (
					<button
						type="button"
						className="prow"
						key={row.id}
						aria-pressed={row.id === props.shown}
						data-pair={row.id}
						onClick={() => props.onPair(row.id)}
					>
						<span className="pid" title={`In the terminal: ${b}/${row.id}`}>
							{props.places.get(row.id)?.join(" · ")}
						</span>
						{isToCome(row) ? (
							<PairToCome standing={standing} />
						) : (
							row.readings.map((reading) => (
								<Cell
									key={reading.reading}
									{...{ row, reading, a, b, standing }}
								/>
							))
						)}
					</button>
				);
			})}
		</section>
	);
});
