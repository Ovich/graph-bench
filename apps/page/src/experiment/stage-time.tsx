// A stage's times on the page (T149, T150; prototype stage-timers): the second quiet line in each box, and the tip with its
// times whole and the time left with how it is computed. All from the instance's `times`: the page computes no rate, so it
// and the CLI say the same.
import type {
	ExperimentStage,
	StageTimes,
	SumLine,
} from "@graph-bench/contracts";
import { type RefObject, useEffect, useState } from "react";
import { localTimeOf } from "../lib/local-time";
import { CONFIRMATION_TIP } from "./mark-tips";
import { waveCountOf } from "./wave-segments";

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
const soFarFrom = ({ startedAt, lineStartedAt }: Partial<StageTimes>) =>
	lineStartedAt ?? startedAt;

/** The second line in a box, whole and short: done `4 min · 23:12–23:16`, under way `since 23:28`, the original's reused
 * `from 14:06`, `stopped` where its line stopped. */
export function StageTime(props: {
	times: Partial<StageTimes> | undefined;
	isStopped: boolean;
}) {
	const words = props.isStopped
		? ["stopped", "stopped"]
		: props.times && timeWordsOf(props.times);
	if (!words) return null;
	const [long, short] = words;
	return (
		<span className="stage-time" data-component="StageTime">
			<span className="long">{long}</span>
			<span className="short">{short}</span>
		</span>
	);
}

function timeWordsOf(times: Partial<StageTimes>): [string, string] | undefined {
	const { startedAt, endedAt, reusedFrom, lines } = times;
	if (reusedFrom)
		return [`from ${hhmm(reusedFrom)}`, `from ${hhmm(reusedFrom)}`];
	if (!startedAt) return undefined;
	const from = hhmm(soFarFrom(times) ?? startedAt);
	if (!endedAt) return [`since ${from}`, `since ${from}`];
	const to = hhmm(endedAt);
	const range = from === to ? from : `${from}–${to}`;
	// V8-8: over several lines no one duration is said
	if (lines) return [range, range];
	const took = boxDurationOf(Date.parse(endedAt) - Date.parse(startedAt));
	return [`${took} · ${range}`, `${took} · ${from}`];
}

/** What something took: `32 s` under a minute, else as the CLI says it. */
export const boxDurationOf = (ms: number) =>
	ms < MINUTE ? `${Math.max(1, Math.floor(ms / 1000))} s` : durationWords(ms);

/** When a stage to come starts: once the one before it is done. */
/** The last box. */
const CONFIRMATION = 4;
const STARTS_WHEN = (version: string) => [
	"",
	"when it has started",
	"when the original's replays are done",
	`when ${version}'s replays are done`,
	"once you or your agent ask for it",
];

const SIGN: Partial<Record<NonNullable<SumLine["by"]>, string>> = {
	times: "× ",
	less: "− ",
	more: "+ ",
};

/** From the replays judged to the judgments they took (runs-cases-waves#D39). */
const JudgmentsSum = ({ sum }: { sum: readonly SumLine[] }) => (
	<dl className="stage-tip-sum">
		{sum.map(({ says, count, by }) => (
			<div key={says} className={by}>
				<dt>{says}</dt>
				<dd>
					{by && SIGN[by]}
					{count.toLocaleString("en")}
				</dd>
			</div>
		))}
	</dl>
);

/** A box's tip: its name and count, then its times whole; under way the time left and how it is computed. Stopped there,
 * when and why; to come after a stop, that it waits on it (D2-6). */
export function StageTipWords(props: {
	name: string;
	count: string | undefined;
	times: Partial<StageTimes> | undefined;
	at: number;
	version: string;
	now: number;
	/** The line stopped at this box: when, why, and who acts next. */
	stopped?: NonNullable<ExperimentStage["halt"]> & { next: string };
	/** What it is late on. */
	late?: string | undefined;
	/** The box the line stopped at, before this one to come. */
	waitsOn?: string | undefined;
}) {
	const { times, now, stopped } = props;
	const rows = (times?.waves ?? []).map((wave, at): [string, string] => [
		`wave ${at + 1}`,
		waveCountOf(wave),
	]);
	if (times?.reused)
		rows.push([
			"reused",
			times.at === 3
				? `${times.reused}, the same outputs judged before`
				: `${times.reused} from other experiments`,
		]);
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
			["next", stopped.next],
		);
	if (props.late) rows.push(["waits", props.late]);
	if (times?.startedAt && times.endedAt)
		rows.push(
			["ended", dayAndTimeOf(times.endedAt)],
			[
				"took",
				times.lines
					? `over ${times.lines} lines`
					: boxDurationOf(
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
			{props.at === CONFIRMATION && (
				<p className="stage-tip-why">{CONFIRMATION_TIP}</p>
			)}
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
			{times?.sum && <JudgmentsSum sum={times.sum} />}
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
