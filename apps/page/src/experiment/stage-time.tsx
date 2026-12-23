// A stage's times on the page (T149, T150; prototype stage-timers): the second quiet line in each box, the tip with its
// times whole, the time left said with how it is computed, the finished track's total. All from the instance's `times`:
// the page computes no rate, so it and the CLI say the same.
import type { ExperimentStage, StageTimes } from "@graph-bench/contracts";
import { type RefObject, useEffect, useId, useState } from "react";
import { localTimeOf } from "../lib/local-time";

const MINUTE = 60_000;

/** `under a minute`, `21 min`, `1 h 5 min`: as the CLI says a stage took. */
export function durationWords(ms: number): string {
	const minutes = Math.round(ms / MINUTE);
	if (minutes < 1) return "under a minute";
	return minutes < 60
		? `${minutes} min`
		: `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
}

const hhmm = (iso: string) => localTimeOf(iso, "minutes");

const DAY = new Intl.DateTimeFormat([], {
	weekday: "short",
	day: "numeric",
	month: "short",
});

/** `Tue 22 Dec, 23:28`. */
function dayAndTimeOf(iso: string): string {
	const parts = Object.fromEntries(
		DAY.formatToParts(new Date(iso)).map(({ type, value }) => [type, value]),
	);
	return `${parts.weekday} ${parts.day} ${parts.month}, ${hhmm(iso)}`;
}

/** The sentence every time left is told by: `about 15 min left: 19 replays to go at 1.3 a minute (the last 5 min)`. */
const timeLeftSentence = ({ words, how }: { words: string; how: string }) =>
	`${words}: ${how}`;

/** V8-8: when a box under way counts its time so far from: this line's start where it began on an earlier one. */
const soFarFrom = ({ startedAt, lineStartedAt }: StageTimes) =>
	lineStartedAt ?? startedAt;

/** The second line in a box: done `4 min · 23:12–23:16`, under way `21 min so far · since 23:28`; short in a narrow box. */
export function StageTime({ times, now }: { times: StageTimes; now: number }) {
	const { startedAt, endedAt, left } = times;
	const from = soFarFrom(times) ?? "";
	// D2-6: replays all reused from an earlier experiment took none of this one's time
	if (!startedAt)
		return times.reused ? (
			<span className="stage-time" data-component="StageTime">
				<span className="long">reused</span>
				<span className="short">reused</span>
			</span>
		) : null;
	const words = endedAt
		? timedDone(startedAt, endedAt, times.lines)
		: left
			? {
					long: `${boxDurationOf(now - Date.parse(from))} so far · since ${hhmm(from)}`,
					short: `${boxDurationOf(now - Date.parse(from))} · since ${hhmm(from)}`,
				}
			: undefined;
	if (!words) return null;
	return (
		<span className="stage-time" data-component="StageTime">
			<span className="long">{words.long}</span>
			<span className="short">{words.short}</span>
		</span>
	);
}

/** A done stage: past an hour the narrow box keeps the duration alone, its range in the tip; V8-8: done over several lines,
 * how many, never one duration across them. */
function timedDone(startedAt: string, endedAt: string, lines?: number) {
	if (lines)
		return {
			long: `over ${lines} lines · ${hhmm(startedAt)}–${hhmm(endedAt)}`,
			short: `${lines} lines`,
		};
	const tookMs = Date.parse(endedAt) - Date.parse(startedAt);
	// past an hour the line keeps the duration alone, its range in the tip: it never outgrows its box
	const long =
		tookMs >= 60 * MINUTE
			? durationWords(tookMs)
			: `${boxDurationOf(tookMs)} · ${hhmm(startedAt)}–${hhmm(endedAt)}`;
	// a narrow box keeps the duration alone, its range in the tip
	return { long, short: boxDurationOf(tookMs) };
}

/** In a box, where room is short: `<1 min` in its first minute, else as the CLI says it. */
const boxDurationOf = (ms: number) =>
	ms < MINUTE / 2 ? "<1 min" : durationWords(ms);

/** When a stage to come starts: once the one before it is done. */
const STARTS_WHEN = (version: string) => [
	"",
	"when the dry run is done",
	"when the original's replays are done",
	`when ${version}'s replays are done`,
	"when judging is done",
];

/** A box's tip: its name and count, then its times whole; under way the time left and how it is computed. Stopped there,
 * when and why; to come after a stop, that it waits on it (D2-6). */
export function StageTipWords(props: {
	name: string;
	count: string | undefined;
	times: StageTimes | undefined;
	at: number;
	version: string;
	now: number;
	/** The line stopped at this box. */
	stopped?: NonNullable<ExperimentStage["halt"]> | undefined;
	/** The box the line stopped at, before this one to come. */
	waitsOn?: string | undefined;
}) {
	const { times, now, stopped } = props;
	const rows = (times?.waves ?? []).map(
		({ done, of }, at): [string, string] => [
			`wave ${at + 1}`,
			`${done} of ${of}`,
		],
	);
	if (times?.reused)
		rows.push(["reused", `${times.reused} from other experiments`]);
	if (times?.startedAt) rows.push(["started", dayAndTimeOf(times.startedAt)]);
	// V8-8: begun on an earlier line, the line at work's own start
	if (times?.lineStartedAt)
		rows.push(["this line", dayAndTimeOf(times.lineStartedAt)]);
	if (stopped)
		rows.push(
			...(stopped.at
				? [["stopped", dayAndTimeOf(stopped.at)] as [string, string]]
				: []),
			["why", stopped.cause],
		);
	if (times?.startedAt && times.endedAt)
		rows.push(
			["ended", dayAndTimeOf(times.endedAt)],
			[
				"took",
				times.lines
					? `over ${times.lines} lines`
					: durationWords(
							Date.parse(times.endedAt) - Date.parse(times.startedAt),
						),
			],
		);
	else if (times?.startedAt && times.left)
		rows.push([
			"so far",
			durationWords(now - Date.parse(soFarFrom(times) ?? times.startedAt)),
		]);
	if (!props.count)
		rows.push(
			props.waitsOn
				? ["waits", `on the stop at ${props.waitsOn}`]
				: ["starts", STARTS_WHEN(props.version)[props.at] ?? ""],
		);
	return (
		<>
			<div className="stage-tip-title">
				{props.name} · {props.count ?? "not started"}
			</div>
			{rows.length > 0 && (
				<dl>
					{rows.map(([what, said]) => (
						<div key={what}>
							<dt>{what}</dt>
							<dd>{said}</dd>
						</div>
					))}
				</dl>
			)}
			{times?.left && (
				<p className="stage-tip-why">{timeLeftSentence(times.left)}</p>
			)}
		</>
	);
}

/**
 * One box's tip opened by a tap in `steps`: a second tap, a tap elsewhere or Escape closes it; hover and focus open it by
 * CSS. Each box says its place by `data-tapped-tip`.
 */
export function useTappedTip(steps: RefObject<HTMLElement | null>) {
	const [open, setOpen] = useState<string>();
	useEffect(() => {
		const onTap = (event: MouseEvent) => {
			const box = (event.target as Element | null)?.closest?.(
				"[data-tapped-tip]",
			);
			const at =
				// a wave's segment shows its cases, no tip over them
				box &&
				steps.current?.contains(box) &&
				!(event.target as Element).closest("button")
					? (box.getAttribute("data-tapped-tip") ?? undefined)
					: undefined;
			if (at !== undefined && (event.target as Element).closest(".stage-tip"))
				return;
			setOpen((was) => (at === undefined || was === at ? undefined : at));
		};
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") setOpen(undefined);
		};
		document.addEventListener("click", onTap);
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("click", onTap);
			document.removeEventListener("keydown", onKey);
		};
	}, [steps]);
	return (at: number) => open === String(at);
}

/** The line's words with their time left a word to point at: its tip the same sentence as the box's. */
export function WordsWithTimeLeft({ stage }: { stage: ExperimentStage }) {
	const id = useId();
	const [isOpen, setOpen] = useState(false);
	const left = stage.times?.at(-1)?.left;
	const at = left ? stage.words.lastIndexOf(left.words) : -1;
	if (!left || at < 0) return <>{stage.words}</>;
	return (
		<>
			{stage.words.slice(0, at)}
			<button
				type="button"
				className="time-left"
				aria-describedby={isOpen ? id : undefined}
				data-component="TimeLeft"
				onClick={() => setOpen((was) => !was)}
				onMouseEnter={() => setOpen(true)}
				onMouseLeave={() => setOpen(false)}
				onFocus={() => setOpen(true)}
				onBlur={() => setOpen(false)}
				onKeyDown={(event) => {
					if (event.key === "Escape") setOpen(false);
				}}
			>
				{left.words}
				{/* drawn only while open: the line's words stay the stage's words */}
				{isOpen && (
					<span className="stage-tip" role="tooltip" id={id}>
						{timeLeftSentence(left)}
					</span>
				)}
			</button>
			{stage.words.slice(at + left.words.length)}
		</>
	);
}

/** ` · 1 h 8 min in all, since 23:12`: the finished track's total, once every stage timed is done. */
export function totalWords(stage: ExperimentStage): string {
	const times = stage.times ?? [];
	const first = times[0]?.startedAt;
	const last = times.at(-1)?.endedAt;
	const isAllDone =
		times.length > 0 && times.every(({ endedAt }) => endedAt) && !stage.halt;
	return isAllDone && first && last
		? ` · ${durationWords(Date.parse(last) - Date.parse(first))} in all, since ${hhmm(first)}`
		: "";
}
