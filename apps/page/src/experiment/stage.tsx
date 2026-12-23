// Where an experiment or a version stands (prototype live-story, T50): one track of five stages, the one under way filled
// by its share, then its words; at a version's head the five named, and under them two lines kept for what is under way or
// what stopped it, its cause and who acts. The words are the instance's, the same the CLI prints.
import {
	type ExperimentStage,
	STAGE_ORDER,
	type StageKind,
	stageNameOf,
} from "@graph-bench/contracts";
import { useId, useRef } from "react";
import { useNow } from "../lib/clock";
import {
	StageTime,
	StageTipWords,
	totalWords,
	useTappedTip,
	WordsWithTimeLeft,
} from "./stage-time";
import "./stage.css";

/** The track's boxes: every stage but the end. */
const TRACK = STAGE_ORDER.filter((kind) => kind !== "ended");

const placeOnTrack = (kind: StageKind) => STAGE_ORDER.indexOf(kind);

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
	stage.kind === "judging" && !stage.halt && !isAllIn(stage)
		? `${stage.countWords ?? stage.words}${WIDEST_PACE}`
		: undefined;

/** A stage's place against where it stands: done, under way, stopped there, or to come. */
function placeOf(stage: ExperimentStage, kind: StageKind): string {
	const at = placeOnTrack(kind);
	const standsAt = placeOnTrack(stage.kind);
	if (stage.kind === "ended" || at < standsAt) return "done";
	if (at === standsAt && isAllIn(stage)) return "done";
	if (at > standsAt) return "";
	return stage.halt ? "halt" : "now";
}

const toneOf = (stage: ExperimentStage) =>
	stage.halt
		? " halt"
		: stage.kind === "ended"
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
		{TRACK.map((kind) => (
			<i key={kind} className={placeOf(stage, kind)} />
		))}
	</span>
);

/** The track and its words, in a line: the experiments list, the experiment's head, a version's row. */
export function StageTrack({
	stage,
	isBrief = false,
}: {
	stage: ExperimentStage;
	/** The experiment's line over its versions: the count without its time left, which the version's own line says (T150). */
	isBrief?: boolean;
}) {
	const late = lateWords(stage, useNow(5_000));
	const left = isBrief && stage.times?.at(-1)?.left;
	const words = left ? stage.words.replace(`, ${left.words}`, "") : stage.words;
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

/** The five stages named, at a version's head, each with how far it is. */
export function StageSteps(props: { stage: ExperimentStage; version: string }) {
	const { stage } = props;
	// T149: each box its time, ticking a minute at a time while one runs; its tip on hover, Tab or a tap
	const now = useNow(60_000);
	const tips = useId();
	const steps = useRef<HTMLDivElement>(null);
	const isOpen = useTappedTip(steps);
	return (
		<div
			ref={steps}
			className={`stage-steps${toneOf(stage)}`}
			data-component="StageSteps"
			style={{ "--share": `${shareOf(stage)}%` } as React.CSSProperties}
		>
			{TRACK.map((kind) => {
				const name = stageNameOf(kind, props.version);
				const place = placeOf(stage, kind);
				const at = placeOnTrack(kind);
				const count =
					place === "done"
						? "done"
						: place
							? `${stage.done ?? 0} of ${stage.of ?? 0} ${stage.unit ?? ""}`
							: undefined;
				const times = stage.times?.find((each) => each.kind === kind);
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
						<i />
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
								kind={kind}
								version={props.version}
								now={now}
								stopped={place === "halt" ? stage.halt : undefined}
								waitsOn={
									!place && stage.halt && stage.kind
										? stageNameOf(stage.kind, props.version)
										: undefined
								}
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

/** What stopped it, its cause whole and who acts next; at a version's head and a pair's. Its judge files waiting, the next
 * is theirs, in the words the experiment's line and the CLI give (D2-2). */
export const HaltWords = ({
	halt,
	waiting,
}: Pick<ExperimentStage, "waiting"> & {
	halt: NonNullable<ExperimentStage["halt"]>;
}) => (
	<span data-component="HaltWords">
		<span className="stage-cause">{halt.cause}</span>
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
