// Where an experiment or a version stands (prototype live-story, T50): one track of five stages, the one under way filled
// by its share, then its words; at a version's head the five named, what stopped one, its cause and who acts, or what is
// late on it, in its tip (sequential-testing §4.1: no line under them). The words are the instance's, the same the CLI prints.
import {
	confirmationsLeftWordsOf,
	type ExperimentStage,
	fullPastOutOfReachWordsOf,
	outOfReachTipOf,
	type RoundView,
	STAGE_ORDER,
	type StageKind,
	stageNameOf,
} from "@graph-bench/contracts";
import { useId, useRef } from "react";
import { countOf } from "../lib/amount-words";
import { useNow } from "../lib/clock";
import { localTimeOf } from "../lib/local-time";
import { CommandCopy } from "../lib/noise-tip";
import { StageTime, StageTipWords, useTappedTip } from "./stage-time";
import { spanWordsOf, WaveSegments } from "./wave-segments";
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
			title={stage.halt?.cause ?? (left ? stage.words : undefined)}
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

/** A box's words where a round in waves says them (sequential-testing §4.0): the count, its second line, its place. */
interface RoundBox {
	count?: string | undefined;
	/** In place of the stage's own time: the original's `from 12:33`, the held-back check's `confirmations left: 2`. */
	line?: { long: string; short: string };
	place?: string;
}

/** The replays and judging boxes count what the round made; a stopped round's say so by their segments, never by words. */
function roundBoxOf(
	kind: StageKind,
	stage: ExperimentStage,
	round: RoundView,
	confirmationsLeft: number | undefined,
): RoundBox | undefined {
	const place = placeOf(stage, kind);
	const isHere = place === "now" || place === "halt";
	const boxPlace = (done: number, of: number) =>
		isHere
			? place
			: of > 0 && done >= of
				? "done"
				: round.stopped
					? "stop"
					: done > 0
						? "idle"
						: "";
	const original = stage.times?.find((each) => each.kind === kind)?.startedAt;
	switch (kind) {
		case "original-replays":
			return {
				count: "reused",
				...(original
					? {
							line: {
								long: `from ${localTimeOf(original, "minutes")}`,
								short: `from ${localTimeOf(original, "minutes")}`,
							},
						}
					: {}),
				place: "done",
			};
		case "version-replays": {
			const { done, of } = round.replays;
			return {
				count: round.quick
					? `quick look · ${countOf(done, "replay")}`
					: done >= of
						? countOf(of, "replay")
						: `${done} of ${countOf(of, "replay")}`,
				place: boxPlace(done, of),
			};
		}
		case "judging": {
			const { done, of } = round.judgments;
			const isJudging = round.waves.some(({ state }) => state === "judging");
			const quickTally = round.quick
				? round.waves[0]?.tally?.words.replace(" · not a verdict yet", "")
				: undefined;
			return {
				count: isJudging
					? `${done} of ${countOf(of, "judgment")}`
					: done === 0
						? undefined
						: [
								countOf(done, "judgment"),
								...(quickTally ? [quickTally] : []),
								...(round.full ? ["--full"] : []),
							].join(" · "),
				// judged whole only once the round is complete: a stopped one's judging stopped too
				place: isHere
					? place
					: round.outcome.final && !round.stopped
						? "done"
						: round.stopped
							? "stop"
							: done > 0
								? "idle"
								: "",
			};
		}
		case "held-back-check":
			// once run, it says so as every stage does; before, it waits for finish once better, else nothing yet
			if (stage.times?.some((each) => each.kind === kind)) return undefined;
			return round.next?.kind === "finish"
				? {
						count: "waits for finish",
						place: "idle",
						line: {
							long: confirmationsLeftWordsOf(confirmationsLeft),
							short:
								confirmationsLeft === undefined
									? "none held back"
									: `left: ${confirmationsLeft}`,
						},
					}
				: { place: "" };
		default:
			return undefined;
	}
}

/** What a box's tip adds of the round: each wave's part, and why it stopped, how --quick or --full left it. */
function RoundTipWords(props: {
	kind: StageKind;
	round: RoundView;
	version: string;
	confirmationsLeft: number | undefined;
}) {
	const { kind, round, version } = props;
	if (kind === "original-replays")
		return (
			<p className="stage-tip-why">
				The original is replayed once per experiment, at start; every version is
				compared with those replays, and the noise band comes from them.
			</p>
		);
	if (kind === "held-back-check")
		return round.next?.kind === "finish" ? (
			<p className="stage-tip-why">
				better · confirm with <CommandCopy line={round.next.line} /> ·{" "}
				{confirmationsLeftWordsOf(props.confirmationsLeft)}. try never reads the
				held-back conversations.
			</p>
		) : (
			<p className="stage-tip-why">
				Only gbench finish reads them, once a version reads better; try never
				does.
			</p>
		);
	if (kind !== "version-replays" && kind !== "judging") return null;
	const rows = round.waves.map((wave): [string, string] => {
		const name = wave.wave === 0 ? "quick look" : `wave ${wave.wave}`;
		if (wave.state === "not replayed")
			return [name, round.quick ? "not replayed (--quick)" : "not needed"];
		if (kind === "version-replays") {
			const { startedAt, endedAt } = wave.replayed ?? {};
			if (wave.state === "waiting" || !startedAt) return [name, "waits"];
			return [
				name,
				`${countOf(wave.replays.of, "replay")} · ${endedAt ? spanWordsOf(startedAt, endedAt) : `since ${localTimeOf(startedAt, "minutes")}`}`,
			];
		}
		const { startedAt, endedAt } = wave.judged ?? {};
		if (wave.state === "judging")
			return [
				name,
				`${wave.judgments.done} of ${countOf(wave.judgments.of, "judgment")}${startedAt ? ` · since ${localTimeOf(startedAt, "minutes")}` : ""}`,
			];
		if (wave.state !== "judged" || !startedAt) return [name, "waits"];
		return [
			name,
			`${countOf(wave.judgments.of, "judgment")}${endedAt ? ` · ${spanWordsOf(startedAt, endedAt)}` : ""}`,
		];
	});
	const { stopped } = round;
	const why =
		kind !== "judging"
			? undefined
			: round.quick
				? `--quick: the round stopped after the quick look (wave 0). gbench try ${version} continues with the waves left, reusing it.`
				: stopped?.why === "futility"
					? outOfReachTipOf({
							version,
							afterWave: stopped.afterWave,
							left: stopped.notReplayed.conversations,
						}).stageTip
					: round.full && round.outOfReachAfter !== undefined
						? fullPastOutOfReachWordsOf(round.outOfReachAfter)
						: undefined;
	return (
		<>
			<dl className="stage-tip-waves">
				{rows.map(([what, said]) => (
					<div key={what}>
						<dt>{what}</dt>
						<dd>{said}</dd>
					</div>
				))}
			</dl>
			{why && <p className="stage-tip-why">{why}</p>}
		</>
	);
}

/** The five stages named, at a version's head, each with how far it is; the one stopped or late says why in its tip. A
 * round in waves (sequential-testing §4.1 item 2) counts its replays and judgments, its waves cut into the two bars; never
 * folded, the same height in every state. */
export function StageSteps(props: {
	stage: ExperimentStage;
	version: string;
	round?: RoundView | undefined;
	confirmationsLeft?: number | undefined;
}) {
	const { stage, round } = props;
	// T149: each box its time, ticking a minute at a time while one runs; its tip on hover, Tab or a tap
	const now = useNow(60_000);
	const late = lateWords(stage, useNow(5_000));
	const tips = useId();
	const steps = useRef<HTMLDivElement>(null);
	const isOpen = useTappedTip(steps);
	const originalAt = stage.times?.find(
		(each) => each.kind === "original-replays",
	)?.startedAt;
	return (
		<div
			ref={steps}
			className={`stage-steps${toneOf(stage)}`}
			data-component="StageSteps"
			style={{ "--share": `${shareOf(stage)}%` } as React.CSSProperties}
		>
			{TRACK.map((kind) => {
				const name = stageNameOf(kind, props.version);
				const boxed =
					round && roundBoxOf(kind, stage, round, props.confirmationsLeft);
				const place = boxed?.place ?? placeOf(stage, kind);
				const at = placeOnTrack(kind);
				const count = boxed
					? boxed.count
					: place === "done"
						? "done"
						: place
							? `${stage.done ?? 0} of ${stage.of ?? 0} ${stage.unit ?? ""}`
							: undefined;
				const times = stage.times?.find((each) => each.kind === kind);
				const tip = `${tips}-${at}`;
				const bar =
					round && (kind === "version-replays" || kind === "judging")
						? kind === "judging"
							? "judging"
							: "replays"
						: undefined;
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
							{boxed?.line ? (
								<span className="stage-time">
									<span className="long">{boxed.line.long}</span>
									<span className="short">{boxed.line.short}</span>
								</span>
							) : (
								times && <StageTime times={times} now={now} />
							)}
						</span>
						<span className="stage-bar">
							{round && bar ? (
								<WaveSegments
									round={round}
									bar={bar}
									version={props.version}
									originalAt={originalAt}
									now={now}
								/>
							) : (
								<i />
							)}
						</span>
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
							{round && (
								<RoundTipWords
									kind={kind}
									round={round}
									version={props.version}
									confirmationsLeft={props.confirmationsLeft}
								/>
							)}
							{place === "halt" && stage.halt && (
								<p className="stage-tip-why">
									<HaltWords halt={stage.halt} waiting={stage.waiting} />
								</p>
							)}
							{place === "now" && late && (
								<p className="stage-tip-why">{late}</p>
							)}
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

/** What stopped it, its cause whole and who acts next; in a stage's tip, the verdict chip's and at a pair's halt. Its judge
 * files waiting, the next is theirs, in the words the experiment's line and the CLI give (D2-2). */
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
