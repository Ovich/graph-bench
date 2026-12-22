// Where an experiment or a version stands (prototype live-story, T50): one track of five stages, the one under way filled
// by its share, then its words; at a version's head the five named, and under them two lines kept for what is under way or
// what stopped it, its cause and who acts. The words are the instance's, the same the CLI prints.
import type { ExperimentStage } from "@graph-bench/contracts";
import { useNow } from "../lib/clock";
import "./stage.css";

const STAGES = 5;
/** From this long without a count moving, the line says when it last did. */
const STALLED_MS = 30_000;

const shareOf = ({ done = 0, of = 0 }: ExperimentStage) =>
	of ? (100 * done) / of : 0;

/** Its count all in, nothing stopping it: done, as the CLI says it ("v1 judged", T123 V2-20). */
const isAllIn = ({ halt, done = 0, of = 0 }: ExperimentStage) =>
	!halt && of > 0 && done >= of;

/** The widest rate and time left judging says after its count (T144): their room is held before they are said. */
const WIDEST_PACE = ", ~999/min, about 99 min left";

/** Judging under way: room for its count's words with the widest rate and time left, so nothing moves when they come. */
const roomOf = (stage: ExperimentStage): string | undefined =>
	stage.at === 3 && !stage.halt && !isAllIn(stage)
		? `${stage.words.split(", ~")[0]}${WIDEST_PACE}`
		: undefined;

/** A stage's place against where it stands: done, under way, stopped there, or to come. */
function placeOf(stage: ExperimentStage, at: number): string {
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

/** What is late on it: judge files waiting for the judging agent (V2-29, the brief's words), a rate limit's next try, or
 * how long its count has not moved. */
function lateWords(stage: ExperimentStage, now: number): string | undefined {
	if (stage.waiting) return stage.waiting;
	if (stage.nextTry) {
		const seconds = Math.max(
			0,
			Math.round((Date.parse(stage.nextTry) - now) / 1000),
		);
		return `next try in ${seconds} s`;
	}
	// a stage all in is late on nothing
	const since =
		stage.since && !isAllIn(stage) ? now - Date.parse(stage.since) : 0;
	return since > STALLED_MS
		? `last progress ${Math.round(since / 1000)} s ago`
		: undefined;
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
export function StageTrack({ stage }: { stage: ExperimentStage }) {
	const late = lateWords(stage, useNow(5_000));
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
					{stage.halt
						? `stopped · ${shortCauseOf(stage.halt.cause)}`
						: stage.words}
					{late && !stage.nextTry && (
						<span className="xp-faint"> · {late}</span>
					)}
				</span>
			</span>
		</span>
	);
}

const NAMES = (version: string) => [
	"dry run",
	"original replays",
	`${version} replays`,
	"judging",
	"held-back check",
];

/** The five stages named, at a version's head, each with how far it is. */
export function StageSteps(props: { stage: ExperimentStage; version: string }) {
	const { stage } = props;
	return (
		<div
			className={`stage-steps${toneOf(stage)}`}
			data-component="StageSteps"
			style={{ "--share": `${shareOf(stage)}%` } as React.CSSProperties}
		>
			{NAMES(props.version).map((name, at) => {
				const place = placeOf(stage, at);
				return (
					<div key={name} className={place}>
						<b>{name}</b>
						<span>
							{place === "done"
								? "done"
								: place
									? `${stage.done ?? 0} of ${stage.of ?? 0} ${stage.unit ?? ""}`
									: "—"}
						</span>
						<i />
					</div>
				);
			})}
		</div>
	);
}

const WHO = {
	agent: { who: "your agent", next: "solves it, then runs its line again" },
	person: { who: "you", next: "your yes, given to your agent" },
} as const;

/** What stopped it, its cause whole and who acts next; at a version's head and a pair's. */
export const HaltWords = ({
	halt,
}: {
	halt: NonNullable<ExperimentStage["halt"]>;
}) => (
	<span data-component="HaltWords">
		<span className="stage-cause">{halt.cause}</span>
		<br />
		<b className="stage-who">{WHO[halt.who].who}:</b> {WHO[halt.who].next}
	</span>
);

/** Three lines kept under the steps, always: what is under way, or what stopped it; nothing moves when it comes. */
export function StageLine({ stage }: { stage: ExperimentStage }) {
	const late = lateWords(stage, useNow(5_000));
	return (
		<p className="stage-line" data-component="StageLine">
			{stage.halt ? (
				<HaltWords halt={stage.halt} />
			) : (
				<>
					{stage.words}
					{late && <span className="xp-faint"> · {late}</span>}
				</>
			)}
		</p>
	);
}
