// Where an experiment or a version stands (prototype live-story, T50): one track of five stages, the one under way filled
// by its share, then its words; at a version's head the five named, and under them two lines kept for what is under way or
// what stopped it, its cause and who acts. The words are the instance's, the same the CLI prints.
import type { ExperimentStage } from "@graph-bench/contracts";
import { type ReactNode, useId, useRef } from "react";
import { useNow } from "../lib/clock";
import {
	StageTime,
	StageTipWords,
	totalWords,
	useTappedTip,
	WordsWithTimeLeft,
} from "./stage-time";
import { WaveSegments } from "./wave-band";
import "./stage.css";

const STAGES = 5;

const shareOf = ({ done = 0, of = 0 }: ExperimentStage) =>
	of ? (100 * done) / of : 0;

/** Its count all in, nothing stopping it: done, as the CLI says it ("v1 judged", T123 V2-20). */
const isAllIn = ({ halt, done = 0, of = 0 }: ExperimentStage) =>
	!halt && of > 0 && done >= of;

/** The widest time left judging says after its count (T144, T150: its rate is in how it is computed): its room is held
 * before it is said. */
const WIDEST_PACE = ", about 99 min left";

/** Judging under way: room for its count's words with the widest time left, so nothing moves when it comes. */
const roomOf = (stage: ExperimentStage): string | undefined =>
	stage.at === 3 && !stage.halt && !isAllIn(stage)
		? `${stage.words.split(", ")[0]}${WIDEST_PACE}`
		: undefined;

/** D4-1: a stage before the one it stands at whose own count is still coming in (the original's replays beside a
 * version's, `try --replays N`): its count from its times, as show's stage line says it. */
const stillComingOf = (stage: ExperimentStage, at: number) => {
	const times = stage.times?.find((each) => each.at === at);
	return at < stage.at && times && times.of > 0 && times.done < times.of
		? times
		: undefined;
};

/** A stage's place against where it stands: done, under way, stopped there, or to come. */
function placeOf(stage: ExperimentStage, at: number): string {
	if (stillComingOf(stage, at)) return stage.halt ? "" : "now";
	if (stage.at === STAGES || at < stage.at) return "done";
	if (at === stage.at && isAllIn(stage)) return "done";
	if (at > stage.at) return "";
	return stage.halt ? "halt" : "now";
}

const toneOf = (stage: ExperimentStage) =>
	stage.halt
		? " halt"
		: stage.at === STAGES
			? " end"
			: stage.nextTry
				? " waiting"
				: "";

/** A halt's cause before its first `: `, the rest at the version's head. */
const shortCauseOf = (cause: string) => cause.split(": ")[0] ?? cause;

/** What is late on it: judge files waiting for the judging agent (V2-29, the brief's words), or a rate limit's next try.
 * A count that stands still is said in the stage's own words, as the CLI says it (W-3b, W-3). */
function lateWords(stage: ExperimentStage, now: number): string | undefined {
	if (stage.waiting) return stage.waiting;
	if (!stage.nextTry) return undefined;
	const seconds = Math.max(
		0,
		Math.round((Date.parse(stage.nextTry) - now) / 1000),
	);
	return `next try in ${seconds} s`;
}

const Track = ({ stage }: { stage: ExperimentStage }) => (
	<span
		className="stage-track"
		aria-hidden="true"
		style={{ "--share": `${shareOf(stage)}%` } as React.CSSProperties}
	>
		{Array.from({ length: STAGES }, (_, at) => (
			// biome-ignore lint/suspicious/noArrayIndexKey: the five stages, always in this order
			<i key={at} className={placeOf(stage, at)} />
		))}
	</span>
);

/** The track and its words, in a line: the experiments list, the experiment's head, a version's row. */
export function StageTrack({
	stage,
	isBrief = false,
}: {
	stage: ExperimentStage;
	/** Over or in the list of versions: the count without its time left, which the version's own line says (T150). */
	isBrief?: boolean;
}) {
	const lateWhole = lateWords(stage, useNow(5_000));
	// whose files they are, each version's own line says
	const late = isBrief ? lateWhole?.replace(/ \([^)]*\)/, "") : lateWhole;
	// before the first replay is in, no time is told yet but that it is being estimated
	const left = stage.times?.at(-1)?.left?.words ?? "estimating…";
	const words = isBrief ? stage.words.replace(`, ${left}`, "") : stage.words;
	return (
		<span
			className={`stage${toneOf(stage)}`}
			data-component="StageTrack"
			title={stage.halt?.cause}
		>
			<Track stage={stage} />
			<span className="stage-words" data-room={roomOf(stage)}>
				{/* one span, words and lateness together: the room beside it is the only other item of its grid */}
				<span>
					{stage.halt ? `stopped · ${shortCauseOf(stage.halt.cause)}` : words}
					{late && !stage.nextTry && (
						<span className="xp-faint"> · {late}</span>
					)}
				</span>
			</span>
		</span>
	);
}

const namesOf = (version: string) => [
	"start",
	"original replays",
	`${version} replays`,
	"judging",
	"confirmation",
];

/** Those the original goes through by itself. */
const ORIGINAL_STAGES = [0, 1, 3];

/** The five stages named, at a version's head, each with how far it is. */
export function StageSteps(props: {
	stage: ExperimentStage;
	version: string;
	/** It is the original, run by itself. */
	isOriginal?: boolean;
	/** A wave's segment pressed. */
	onWave?: (n: number) => void;
}) {
	const { stage } = props;
	// T149: each box its time, ticking a minute at a time while one runs; its tip on hover, Tab or a tap
	const now = useNow(60_000);
	const tips = useId();
	const steps = useRef<HTMLDivElement>(null);
	const isOpen = useTappedTip(steps);
	return (
		<div
			ref={steps}
			className={`stage-steps${props.isOriginal ? " own" : ""}${toneOf(stage)}`}
			data-component="StageSteps"
			style={{ "--share": `${shareOf(stage)}%` } as React.CSSProperties}
		>
			{namesOf(props.version).map((name, at, names) => {
				if (props.isOriginal && !ORIGINAL_STAGES.includes(at)) return null;
				const place = placeOf(stage, at);
				const coming = stillComingOf(stage, at);
				const count = coming
					? `${coming.done} of ${coming.of} ${coming.at === 3 ? "judgments" : "replays"}`
					: place === "done"
						? "done"
						: place
							? `${stage.done ?? 0} of ${stage.of ?? 0} ${stage.unit ?? ""}`
							: undefined;
				const times = stage.times?.find((each) => each.at === at);
				const tip = `${tips}-${at}`;
				return (
					<div
						key={name}
						className={`${place}${isOpen(at) ? " open" : ""}`}
						// biome-ignore lint/a11y/noNoninteractiveTabindex: each stage is reached by Tab to read its times
						tabIndex={0}
						aria-describedby={tip}
						data-tapped-tip={at}
					>
						<b>{name}</b>
						<span className="count">
							{count ?? "—"}
							{times && <StageTime times={times} now={now} />}
						</span>
						{times?.waves ? (
							<WaveSegments
								waves={times.waves}
								unit={at === 3 ? "judgment" : "replay"}
								onWave={props.onWave}
							/>
						) : (
							<i />
						)}
						<span
							className="stage-tip"
							role="tooltip"
							id={tip}
							data-component="StageTip"
						>
							<StageTipWords
								name={name}
								count={count}
								times={times}
								at={at}
								version={props.version}
								now={now}
								stopped={place === "halt" ? stage.halt : undefined}
								waitsOn={!place && stage.halt ? names[stage.at] : undefined}
							/>
						</span>
					</div>
				);
			})}
		</div>
	);
}

// V5-m3: who acts next, said as a sentence
const WHO = {
	agent: "your agent fixes this, then runs the line again.",
	person: "your agent waits for your yes.",
} as const;

/** The words that name a log and its path, the path up to the next `; `, `, ending:` or the end. */
const LOG_NAMED = /(its log): (.+?)(?=; |, ending:|$)/g;

/** D5-2: a cause with its log paths in the tooltip of the words that name them, the panel's body kept short. */
function CauseWords({ cause }: { cause: string }) {
	const parts: ReactNode[] = [];
	let from = 0;
	for (const found of cause.matchAll(LOG_NAMED)) {
		const [whole, named, paths] = found;
		parts.push(cause.slice(from, found.index));
		parts.push(
			<span key={found.index} className="stage-log" title={paths}>
				{named}
			</span>,
		);
		from = found.index + whole.length;
	}
	parts.push(cause.slice(from));
	return <span className="stage-cause">{parts}</span>;
}

/** What stopped it, its cause whole and who acts next; at a version's head and a pair's. Its judge files waiting, the next
 * is theirs, in the words the experiment's line and the CLI give (D2-2). */
export const HaltWords = ({
	halt,
	waiting,
}: Pick<ExperimentStage, "waiting"> & {
	halt: NonNullable<ExperimentStage["halt"]>;
}) => (
	<span data-component="HaltWords">
		<CauseWords cause={halt.cause} />
		<br />
		<b className="stage-who">Next:</b> {waiting ?? WHO[halt.who]}
	</span>
);

/** Three lines kept under the steps, always: what is under way, or what stopped it; nothing moves when it comes. */
export function StageLine({ stage }: { stage: ExperimentStage }) {
	const late = lateWords(stage, useNow(5_000));
	return (
		<p className="stage-line" data-component="StageLine">
			{stage.halt ? (
				<HaltWords halt={stage.halt} waiting={stage.waiting} />
			) : (
				<>
					{/* T150: the time left a word to point at, its tip how it is computed */}
					<WordsWithTimeLeft stage={stage} />
					{late && <span className="xp-faint"> · {late}</span>}
					{/* T149: the finished track's total */}
					{totalWords(stage) && (
						<span className="xp-faint">{totalWords(stage)}</span>
					)}
				</>
			)}
		</p>
	);
}
