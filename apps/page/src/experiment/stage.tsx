// How far a version is: in its row, one track of five stages and its words; at its head the five named, each with its count
// and its times, what stopped it and who acts in the box it stopped at. The words are the instance's, the same the CLI
// prints.
import {
	type ExperimentStage,
	keptBefore,
	type StageTimes,
} from "@graph-bench/contracts";
import { type ReactNode, useId, useRef } from "react";
import { useNow } from "../lib/clock";
import { StageTime, StageTipWords, useTappedTip } from "./stage-time";
import { WaveSegments } from "./wave-segments";
import "./stage.css";

const STAGES = 5;
export const ORIGINAL_REPLAYS = 1;
export const JUDGING = 3;

const shareOf = ({ done = 0, of = 0 }: Pick<ExperimentStage, "done" | "of">) =>
	of ? (100 * done) / of : 0;

/** Its count all in, nothing stopping it: done, as the CLI says it ("v1 judged", T123 V2-20). At judging, or confirming, with nothing to
 * ask, every output the same on both sides, it is too. */
const isAllIn = ({ at, halt, done = 0, of = 0 }: ExperimentStage) =>
	!halt && (of > 0 || at >= 3) && done >= of;

/** D4-1: a stage before the one it stands at whose own count is still coming in (the original's replays beside a
 * version's, `try --replays N`): its count from its times, as show's stage line says it. */
const stillComingOf = (stage: ExperimentStage, at: number) => {
	const times = stage.times?.find((each) => each.at === at);
	return at < stage.at && times && times.of > 0 && times.done < times.of
		? times
		: undefined;
};

/** Its server starts, and the original's: nothing of it is sent yet. */
const isStarting = ({ start }: ExperimentStage) =>
	start !== undefined && start.endedAt === undefined;

/** How much of its own count is in, for its box's bar. */
function boxShareOf(stage: ExperimentStage, at: number): number {
	if (isStarting(stage)) return 0;
	if (at !== stage.at) return shareOf(stillComingOf(stage, at) ?? {});
	return Math.max(shareOf(stage), shareOf(stage.judgments ?? {}));
}

/** A stage's place against where it stands: done, under way, stopped there, or to come. */
function placeOf(stage: ExperimentStage, at: number): string {
	if (isStarting(stage)) return at === 0 ? "now" : "";
	if (stillComingOf(stage, at)) return stage.halt ? "" : "now";
	if (stage.at === STAGES || at < stage.at) return "done";
	if (at === stage.at && isAllIn(stage)) return "done";
	if (at > stage.at) return "";
	return stage.halt ? "halt" : "now";
}

export const isDoneAt = (stage: ExperimentStage, at: number): boolean =>
	placeOf(stage, at) === "done";

/** F10: judged a wave at a time, its judging is under way while the next one is replayed. */
const isJudgingOn = ({ at, halt, judged }: ExperimentStage) =>
	judged !== undefined && at < 3 && !halt;

const toneOf = (stage: ExperimentStage) =>
	stage.halt
		? " halt"
		: stage.at === STAGES
			? " end"
			: stage.nextTry
				? " waiting"
				: "";

/** A halt's cause before its first `: `, the rest at the version's head. */
export const shortCauseOf = (cause: string) => cause.split(": ")[0] ?? cause;

/** What is late on it: its replays wait for a judge (V2-29), or a rate limit's next try.
 * A count that stands still is said in the stage's own words, as the CLI says it (W-3b, W-3). */
function lateWords(
	stage: ExperimentStage,
	now: number,
	isJudgeAwaited: boolean | undefined,
): string | undefined {
	if (isJudgeAwaited) return "waiting for a judge";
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

/** The track and its words, in a version's row: its count, without the time left, which its box says at its head (T150). */
export function StageTrack({
	stage,
	stoppedWords,
}: {
	stage: ExperimentStage;
	/** What stopped it, whole in one line. */
	stoppedWords?: string | undefined;
}) {
	// before the first replay is in, no time is told yet but that it is being estimated
	const left = stage.times?.at(-1)?.left?.words ?? "estimating…";
	return (
		<span
			className={`stage${toneOf(stage)}`}
			data-component="StageTrack"
			title={stage.halt?.cause}
		>
			<Track stage={stage} />
			<span className="stage-words">
				{stage.halt
					? (stoppedWords ?? `stopped · ${shortCauseOf(stage.halt.cause)}`)
					: stage.words.replace(`, ${left}`, "")}
			</span>
		</span>
	);
}

const namesOf = (version: string, against = "original") => [
	"start",
	`${against} replays`,
	`${version} replays`,
	"judging",
	"confirmation",
];

/** `13 of 16 replays` while they come in, then `16 replays`; `reused` where none was sent for this version; the
 * replays judged so far while a further wave is replayed. */
function countOf(
	stage: ExperimentStage,
	at: number,
	place: string,
): string | undefined {
	const times = stage.times?.find((each) => each.at === at);
	if (at === 0)
		return place === "now"
			? "under way"
			: place === "halt"
				? "not started"
				: "done";
	const unit = at === 3 ? "replays judged" : "replays";
	const { judged } = stage;
	if (at === 3 && judged && stage.at < at)
		return `${judged.done} of ${Math.max(judged.of, stage.of ?? 0)} ${unit}`;
	/** Of replays coming in, those of the last wave are what is waited for: the ones kept are its tip's to say, since a box
	 * a line higher while they come in would move every row under it. */
	const soFar = (done: number, of: number, counts: string) => {
		const kept = at === 3 ? 0 : keptBefore(times?.waves);
		return kept
			? `${done - kept} of ${of - kept} new ${counts}`
			: `${done} of ${of} ${counts}`;
	};
	const coming = isStarting(stage) ? undefined : stillComingOf(stage, at);
	if (coming) return soFar(coming.done, coming.of, unit);
	if (place === "done")
		return !times?.of || at === 4
			? (at === 4 && stage.cameTo) || "done"
			: isReused(times)
				? "reused"
				: `${at === 3 ? `${times.of} of ` : ""}${times.of.toLocaleString("en")} ${unit}`;
	return place
		? soFar(stage.done ?? 0, stage.of ?? 0, stage.unit ?? unit)
		: undefined;
}

const isReused = ({ reusedFrom, reused, of }: StageTimes) =>
	reusedFrom !== undefined || (reused !== undefined && reused >= of);

/** What confirmed a version, opened: the stages before it are only done, and what it took stands in its own box. */
const confirmingStage = (
	stage: ExperimentStage,
	{ startedAt, judgedAt }: ConfirmationOpen,
): ExperimentStage => ({
	at: 5,
	words: stage.words,
	...(stage.start ? { start: stage.start } : {}),
	times: [
		{
			at: 4,
			name: "confirmation",
			done: 0,
			of: 0,
			...(startedAt ? { startedAt } : {}),
			...(judgedAt ? { endedAt: judgedAt } : {}),
		},
	],
});

/** The comparison that confirmed a version, as its box says it. */
export interface ConfirmationOpen {
	/** The replays it was judged on. */
	replays: number;
	startedAt?: string | undefined;
	judgedAt?: string | undefined;
}

/** What the boxes of one strip share: the tip a tap opened, the time their tips count to. */
function useStageBoxes() {
	// T149: what is under way has its time so far in its tip, ticking a minute at a time
	const now = useNow(60_000);
	const tips = useId();
	const steps = useRef<HTMLDivElement>(null);
	const isOpen = useTappedTip(steps);
	return { steps, shared: { now, tips, isOpen } };
}

/** One stage: its name, how far it is, its time and its bar; its tip, both whole. */
function StageBox(props: {
	stage: ExperimentStage;
	at: number;
	names: readonly string[];
	version: string;
	/** No line is at work on it: what is left of a count is under way no more. */
	isAtRest?: boolean | undefined;
	/** Its line stopped before the last of them. */
	isStopped?: boolean | undefined;
	confirmation?: ConfirmationOpen | undefined;
	/** Its replays are in, and nobody asks for its judge files. */
	isJudgeAwaited?: boolean | undefined;
	/** What it is, or waits for, until it begins. */
	toCome?: string | undefined;
	/** Begun, what the rest of it waits for. */
	waitsFor?: string | undefined;
	/** A wave's segment pressed. */
	onWave?: ((n: number) => void) | undefined;
	shared: ReturnType<typeof useStageBoxes>["shared"];
}) {
	const { stage, at, names, confirmation, version } = props;
	const { now, tips, isOpen } = props.shared;
	const name = names[at] ?? "";
	const standing =
		at === JUDGING && isJudgingOn(stage) ? "now" : placeOf(stage, at);
	const isLeft = props.isAtRest && standing === "now";
	const place = isLeft ? "" : standing;
	const count =
		confirmation && at === 4
			? `${confirmation.replays.toLocaleString("en")} replays judged`
			: countOf(stage, at, isLeft && at === 0 ? "halt" : standing);
	const times = stage.times?.find((each) => each.at === at);
	const waves =
		times?.waves ?? (at === JUDGING ? stage.judged?.waves : undefined);
	const tip = `${tips}-${at}`;
	if (props.toCome && !count)
		return <StepToCome name={name} says={props.toCome} />;
	return (
		<div
			className={`${place}${isOpen(at) ? " open" : ""}`}
			// biome-ignore lint/a11y/noNoninteractiveTabindex: each stage is reached by Tab to read its times
			tabIndex={0}
			aria-describedby={tip}
			data-tapped-tip={at}
			style={{ "--share": `${boxShareOf(stage, at)}%` } as React.CSSProperties}
		>
			<b>{name}</b>
			<span className="count">
				{count ?? "—"}
				{/* not begun, or left by a stop: no time goes on */}
				{(place || (isLeft && props.isStopped)) && !props.waitsFor && (
					<StageTime
						times={at ? times : stage.start}
						isStopped={!place || place === "halt"}
					/>
				)}
				{props.waitsFor && <span className="stage-time">{props.waitsFor}</span>}
			</span>
			{waves ? (
				<WaveSegments
					waves={waves}
					lastShare={at === stage.at ? shareOf(stage.judgments ?? {}) : 0}
					isMoreToCome={!times}
					unit={at === JUDGING ? "replays judged" : "replays"}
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
					times={at ? times : stage.start}
					at={at}
					version={version}
					now={now}
					{...(place === "halt" && stage.halt
						? {
								stopped: {
									...stage.halt,
									next: nextWordsOf(stage.halt, props.isJudgeAwaited),
								},
							}
						: {})}
					late={
						place === "now" && at <= stage.at
							? lateWords(stage, now, props.isJudgeAwaited)
							: undefined
					}
					waitsOn={!place && stage.halt ? names[stage.at] : undefined}
				/>
			</span>
		</div>
	);
}

/** A step that did not begin, in plain words what it is. */
export const StepToCome = (props: { name: string; says: string }) => (
	<div className="next">
		<b>{props.name}</b>
		<span className="count">{props.says}</span>
	</div>
);

/** The five stages named, at a version's head, each with how far it is. */
export function StageSteps(props: {
	stage: ExperimentStage;
	version: string;
	/** The version it is judged against, where that isn't the original. */
	against?: string | undefined;
	isJudgeAwaited?: boolean;
	/** No line is at work on it, and some of its replays never came. */
	isStopped?: boolean;
	/** What confirmed it is what is open. */
	confirmation?: ConfirmationOpen | undefined;
	/** A wave's segment pressed. */
	onWave?: (n: number) => void;
}) {
	const { confirmation, version } = props;
	const stage = confirmation
		? confirmingStage(props.stage, confirmation)
		: props.stage;
	const { steps, shared } = useStageBoxes();
	return (
		<div
			ref={steps}
			className={`stage-steps${toneOf(stage)}`}
			data-component="StageSteps"
		>
			{namesOf(version, props.against).map((name, at, names) => (
				<StageBox
					key={name}
					{...{ stage, at, names, version, confirmation, shared }}
					isJudgeAwaited={props.isJudgeAwaited}
					isAtRest={props.isStopped}
					isStopped={props.isStopped}
					onWave={props.onWave}
				/>
			))}
		</div>
	);
}

const ORIGINAL_NAMES = ["your app", "original replays", "", "judging"];

/** With no word of its waves: its cases are one list. */
const inOneList = ({
	times = [],
	judged,
	...stage
}: ExperimentStage): ExperimentStage => ({
	...stage,
	times: times.map(({ waves: _, ...each }) => each),
	...(judged ? { judged: { done: judged.done, of: judged.of } } : {}),
});

/** The original's own, among the steps that come before and after them (runs-cases-waves#D36). */
export function OriginalStages(props: {
	/** None before it is replayed. */
	stage?: ExperimentStage | undefined;
	isAtRest: boolean;
	isJudgeAwaited?: boolean;
	/** The app's box, once the original's code started there or did not have to. */
	app: ReactNode;
	cases: ReactNode;
	/** What its replays and its judging are, or wait for, until each begins. */
	toCome: { replays: string; judging: string };
	/** What its replays wait for, where some are in. */
	replaysWaitFor?: string | undefined;
	/** The version to come, while there is none. */
	next?: ReactNode;
}) {
	const { isAtRest, toCome } = props;
	const stage = props.stage ? inOneList(props.stage) : NOT_BEGUN;
	const { steps, shared } = useStageBoxes();
	const boxOf = (at: number, says?: string, waitsFor?: string) => (
		<StageBox
			{...{ stage, at, isAtRest, shared }}
			names={ORIGINAL_NAMES}
			version="original"
			isJudgeAwaited={props.isJudgeAwaited}
			toCome={says}
			waitsFor={waitsFor}
		/>
	);
	return (
		<div
			ref={steps}
			className={`stage-steps own${toneOf(stage)}`}
			data-component="StageSteps"
		>
			{["now", "halt"].includes(placeOf(stage, 0)) && stage !== NOT_BEGUN
				? boxOf(0)
				: props.app}
			{props.cases}
			{boxOf(ORIGINAL_REPLAYS, toCome.replays, props.replaysWaitFor)}
			{boxOf(JUDGING, toCome.judging)}
			{props.next}
		</div>
	);
}

/** Nothing was asked of it: no box of its own is done or under way. */
const NOT_BEGUN: ExperimentStage = { at: 0, words: "" };

// V5-m3: who acts next, said as a sentence
const WHO = {
	agent: "your agent fixes this, then runs the line again.",
	person: "your agent waits for your yes.",
} as const;

/** Who acts next on what stopped it; its judge files waiting, a judge does (D2-2). */
const nextWordsOf = (
	{ who }: NonNullable<ExperimentStage["halt"]>,
	isJudgeAwaited: boolean | undefined,
) =>
	isJudgeAwaited
		? "your agent has the rest judged, with gbench judge --panel."
		: WHO[who];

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

/** What stopped it, its cause whole and who acts next, over a pair of it. */
export const HaltWords = ({
	halt,
	isJudgeAwaited,
}: {
	halt: NonNullable<ExperimentStage["halt"]>;
	isJudgeAwaited?: boolean;
}) => (
	<span data-component="HaltWords">
		<CauseWords cause={halt.cause} />
		<br />
		<b className="stage-who">Next:</b> {nextWordsOf(halt, isJudgeAwaited)}
	</span>
);
