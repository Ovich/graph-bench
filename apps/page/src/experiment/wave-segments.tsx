// A round's waves on the replays and judging bars (sequential-testing §4.1 item 2, prototype segs): a segment a wave, the
// quick look narrower; done, under way filled by its share, to come, or not needed; the wave that decided a stop ringed,
// kept so after --full. Each is a link to its band of cases and explains itself: its counts, times, tally and what the
// round cost so far; a hollow one what a later round could add, never at what cost.
import {
	dollarsText,
	durationWords,
	type RoundView,
	type WaveView,
	waveSpanOf,
} from "@graph-bench/contracts";
import type { CSSProperties } from "react";
import { countOf } from "../lib/amount-words";
import { localTimeOf } from "../lib/local-time";
import { NoiseTip, type NoiseTipSays } from "../lib/noise-tip";

/** The band of cases a segment leads to: a wave's, or the one of the waves not replayed (SQ11's bands carry it as `id`). */
export const waveBandIdOf = (wave: number | "not replayed"): string =>
	`wave-band-${wave === "not replayed" ? "not-replayed" : wave}`;

/** How long a band stays ringed once a segment led to it. */
const RING_MS = 2_400;

/** A segment's link: its band scrolled to (at once under reduced motion), focused, and ringed a moment. */
function goToBand(id: string) {
	const band = document.getElementById(id);
	if (!band) return;
	const isReduced = window.matchMedia(
		"(prefers-reduced-motion: reduce)",
	).matches;
	band.scrollIntoView({
		block: "start",
		behavior: isReduced ? "auto" : "smooth",
	});
	band.focus({ preventScroll: true });
	band.setAttribute("data-ringed", "");
	setTimeout(() => band.removeAttribute("data-ringed"), RING_MS);
}

type WaveBar = "replays" | "judging";

type SegmentState = "done" | "now" | "to-come" | "not-needed";

/** A wave on a bar: done, under way with its share, to come, or not needed. */
export function segmentOf(
	wave: WaveView,
	bar: WaveBar,
): { state: SegmentState; share?: number } {
	if (wave.state === "not replayed") return { state: "not-needed" };
	const count = bar === "replays" ? wave.replays : wave.judgments;
	const isUnderway =
		bar === "replays" ? wave.state === "replaying" : wave.state === "judging";
	if (isUnderway)
		return {
			state: "now",
			share: count.of ? (100 * count.done) / count.of : 0,
		};
	const isDone =
		bar === "replays"
			? wave.state === "judging" || wave.state === "judged"
			: wave.state === "judged";
	return { state: isDone ? "done" : "to-come" };
}

/** The wave a stop came after: the stop's own, else, after --full, the one that put better out of reach. */
export const decidingWaveOf = (round: RoundView): number | undefined =>
	round.waves.find(({ decidedStop }) => decidedStop)?.wave ??
	round.outOfReachAfter;

const hhmm = (at: string) => localTimeOf(at, "minutes");

/** `9 min · 13:43–13:56`. */
export const spanWordsOf = (startedAt: string, endedAt: string): string =>
	`${durationWords(Date.parse(endedAt) - Date.parse(startedAt))} · ${hhmm(startedAt)}–${hhmm(endedAt)}`;

const waveTitleOf = (wave: number) =>
	wave === 0 ? "quick look (wave 0)" : `wave ${wave}`;

const conversationsWordsOf = (conversations: WaveView["conversations"]) =>
	`${conversations.length}: ${conversations.map(({ key, label }) => label ?? key).join(", ")}`;

/** A done or under-way segment's tip: conversations, replays, judgments, the original reused, time, tally, so far. */
export function segmentTipOf({
	wave,
	bar,
	version,
	originalAt,
	now,
}: {
	wave: WaveView;
	bar: WaveBar;
	version: string;
	/** When the original was replayed, once, at the experiment's start. */
	originalAt?: string | undefined;
	now: number;
}): NoiseTipSays {
	const { replays, judgments, replayed, judged } = wave;
	const rows: [string, string][] = [
		["conversations", conversationsWordsOf(wave.conversations)],
		[
			"replays",
			wave.wave === 0
				? `${replays.of}: one case a conversation, once`
				: wave.state === "replaying"
					? `${replays.done} of ${replays.of}`
					: `${replays.of}`,
		],
		[
			"judgments",
			wave.state === "judging"
				? `${judgments.done} of ${judgments.of}`
				: `${judgments.of}`,
		],
	];
	if (bar === "replays") {
		if (originalAt)
			rows.push(["original", `reused · replayed once at ${hhmm(originalAt)}`]);
		if (replayed?.startedAt && replayed.endedAt)
			rows.push(["time", spanWordsOf(replayed.startedAt, replayed.endedAt)]);
		else if (replayed?.startedAt)
			rows.push(["time", `since ${hhmm(replayed.startedAt)}`]);
		else if (wave.state === "waiting")
			rows.push([
				"time",
				"after the wave before it, only if better is still in reach",
			]);
	} else {
		if (judged?.startedAt && judged.endedAt)
			rows.push(["time", spanWordsOf(judged.startedAt, judged.endedAt)]);
		else if (judged?.startedAt)
			rows.push([
				"time",
				[
					`${durationWords(now - Date.parse(judged.startedAt))} so far`,
					`since ${hhmm(judged.startedAt)}`,
					...(judged.left ? [judged.left.words] : []),
				].join(" · "),
			]);
		else rows.push(["time", "after its replays"]);
		if (wave.tally) rows.push(["tally", wave.tally.words]);
	}
	if (wave.soFar)
		rows.push([
			"so far",
			`${dollarsText(wave.soFar.dollars)} for ${countOf(wave.soFar.replays, "replay")} · ${durationWords(wave.soFar.sinceRoundMs)} since the round started`,
		]);
	return {
		title: `${waveTitleOf(wave.wave)} · ${bar === "replays" ? `${version} replays` : "judging"}`,
		rows,
	};
}

/** The waves not replayed, together: what a later round could add and about how long it would take; never a cost. */
export function hollowTipOf({
	round,
	version,
}: {
	round: RoundView;
	version: string;
}): NoiseTipSays {
	const hollow = round.waves.filter(({ state }) => state === "not replayed");
	const first = hollow[0]?.wave ?? 0;
	const last = hollow.at(-1)?.wave ?? first;
	const sum = (of: (wave: WaveView) => number) =>
		hollow.reduce((total, wave) => total + of(wave), 0);
	const isTimed = hollow.every(({ minutes }) => minutes !== undefined);
	const rows: [string, string][] = [
		[
			"conversations",
			conversationsWordsOf(
				hollow.flatMap(({ conversations }) => conversations),
			),
		],
		[
			"replays",
			`${sum(({ replays }) => replays.of)}, and ${countOf(
				sum(({ judgments }) => judgments.of),
				"judgment",
			)}`,
		],
		...(isTimed && hollow.length > 0
			? ([["time", `about ${sum(({ minutes }) => minutes ?? 0)} min`]] as [
					string,
					string,
				][])
			: []),
	];
	return {
		title: `${waveSpanOf(first, last)} · not replayed yet`,
		rows,
		says: ["a later round can add them"],
		commands: [
			round.quick ? `gbench try ${version}` : `gbench try ${version} --full`,
		],
	};
}

/** A bar of the round's waves: one segment a wave, each a link to its band, its tip on hover, focus and tap. */
export function WaveSegments(props: {
	round: RoundView;
	bar: WaveBar;
	version: string;
	originalAt?: string | undefined;
	now: number;
}) {
	const { round, bar, version } = props;
	const deciding = decidingWaveOf(round);
	const hollowTip = hollowTipOf(props);
	return (
		// biome-ignore lint/a11y/useSemanticElements: a group of links by wave, which no element is
		<span
			className="wave-segments"
			role="group"
			aria-label={`${bar === "replays" ? `${version} replays` : "judging"} by wave`}
			data-component="WaveSegments"
			style={
				{
					"--waves": Math.max(1, round.waves.length - 1),
				} as CSSProperties
			}
		>
			{round.waves.map((wave) => {
				const { state, share } = segmentOf(wave, bar);
				const isHollow = state === "not-needed";
				const decides = wave.wave === deciding;
				const name = waveTitleOf(wave.wave);
				const label = isHollow
					? `${name}: not replayed yet. Show them in the cases`
					: `${name} ${bar}: ${state === "now" ? "under way" : state === "done" ? "done" : "waits"}${decides ? ", decided the stop" : ""}. Show its cases`;
				return (
					<NoiseTip
						key={wave.wave}
						className={`wave-segment ${state}${wave.wave === 0 ? " quick-look" : ""}${decides ? " decides" : ""}`}
						label={label}
						tip={
							isHollow
								? hollowTip
								: segmentTipOf({ ...props, wave, now: props.now })
						}
						onPress={() =>
							goToBand(waveBandIdOf(isHollow ? "not replayed" : wave.wave))
						}
						{...(share === undefined
							? {}
							: { style: { "--share": `${share}%` } as CSSProperties })}
					/>
				);
			})}
		</span>
	);
}
