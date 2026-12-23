// The bands a version's cases are grouped under, one a wave of its round (sequential-testing §4.1 item 8, prototype
// WaveBand): the quick look, then waves 1…n, each with its tally and its time, a bar while it is judged; the waves a stop
// or a quick look left, folded under "Not replayed"; the conversations held back for finish, folded under "Held back".
// Each band says the same from the first replay to the result: only its words change, never its height.
import {
	decidedStopWordsOf,
	type LabelledConversation,
	type RoundView,
	type WaveView,
	waveSpanOf,
} from "@graph-bench/contracts";
import { type ReactNode, useState } from "react";
import { countOf } from "../lib/amount-words";
import { localTimeOf } from "../lib/local-time";
import { NoiseTip } from "../lib/noise-tip";
import "./wave-band.css";
import { waveBandIdOf } from "./wave-segments";

const hhmm = (iso: string) => localTimeOf(iso, "minutes");

/** `13:56–14:06`: from its first replay to its last answer; none before it began. */
function spanOf({ replayed, judged }: WaveView): string | undefined {
	const from = replayed?.startedAt ?? judged?.startedAt;
	const to = judged?.endedAt;
	return from && to ? `${hhmm(from)}–${hhmm(to)}` : undefined;
}

/** `Quick look · wave 0 · 7 cases, one replay each`, `Wave 1 · 3 conversations · 9 cases`. */
function headOf(wave: WaveView): ReactNode {
	return wave.wave === 0 ? (
		<>
			<b>Quick look</b> · wave 0 · {countOf(wave.cases.length, "case")}, one
			replay each
		</>
	) : (
		<>
			<b>Wave {wave.wave}</b> ·{" "}
			{countOf(wave.conversations.length, "conversation")} ·{" "}
			{countOf(wave.cases.length, "case")}
		</>
	);
}

/** What a band's right end says, by its wave's state. */
function WaveStanding({ wave, round }: { wave: WaveView; round: RoundView }) {
	const { judgments, replays } = wave;
	if (wave.state === "judging") {
		const share = judgments.of ? judgments.done / judgments.of : 0;
		return (
			<>
				<span className="wave-bar" aria-hidden="true">
					<i style={{ width: `${Math.round(share * 100)}%` }} />
				</span>
				<span>
					{judgments.done} of {countOf(judgments.of, "judgment")}
					{wave.judged?.left ? ` · ${wave.judged.left.words}` : ""}
				</span>
			</>
		);
	}
	if (wave.state === "replaying")
		return (
			<span>
				{replays.done} of {countOf(replays.of, "replay")}
			</span>
		);
	if (wave.state === "waiting")
		return (
			<span className="xp-faint">
				replayed after{" "}
				{wave.wave === 1 ? "the quick look" : `wave ${wave.wave - 1}`}
				{round.full ? "" : ", if better is still in reach"}
			</span>
		);
	const span = spanOf(wave);
	return (
		<>
			{wave.decidedStop && (
				<span className="wave-decided">
					{decidedStopWordsOf(
						round.continuedFull ? { continuedFull: true } : {},
					)}
				</span>
			)}
			{wave.tally && <span>{wave.tally.words}</span>}
			{span && <span className="xp-faint">{span}</span>}
		</>
	);
}

/** A wave's tip: its conversations, replays, judgments and time. */
function waveTipOf(wave: WaveView) {
	const span = spanOf(wave);
	return {
		title: wave.wave === 0 ? "Quick look · wave 0" : `Wave ${wave.wave}`,
		rows: [
			[
				"conversations",
				`${wave.conversations.length}: ${wave.conversations.map((each) => each.label ?? each.key).join(", ")}`,
			],
			[
				"replays",
				`${wave.replays.done} of ${wave.replays.of}${wave.wave === 0 ? ", one a conversation's first case" : ""}`,
			],
			[
				"judgments",
				`${wave.judgments.done} of ${wave.judgments.of}${wave.judgments.kept ? `, ${wave.judgments.kept} kept from earlier` : ""}`,
			],
			...(span ? [["time", span] as const] : []),
		] as const,
		...(wave.tally ? { says: [wave.tally.words] } : {}),
	};
}

/** One wave's band over its cases; the segment of its wave in the stage's bars leads here. */
export function WaveBand({
	wave,
	round,
}: {
	wave: WaveView;
	round: RoundView;
}) {
	return (
		<div
			className="wave-band"
			id={waveBandIdOf(wave.wave)}
			tabIndex={-1}
			data-component="WaveBand"
			data-wave={wave.wave}
		>
			<NoiseTip tip={waveTipOf(wave)} className="wave-band-head">
				{headOf(wave)}
			</NoiseTip>
			<span className="wave-band-end">
				<WaveStanding wave={wave} round={round} />
			</span>
		</div>
	);
}

/** A conversation folded under a band: its key and label on one line, its cases under it once shown. */
function FoldedConversations({
	conversations,
	isOpen,
}: {
	conversations: readonly LabelledConversation[];
	isOpen: boolean;
}) {
	return (
		<div className="wave-folded">
			{conversations.map((conversation) => (
				<div key={conversation.key}>
					<div className="wave-folded-line">
						<code>{conversation.key}</code>
						<span>
							{conversation.label} ·{" "}
							{countOf(conversation.cases.length, "case")}
						</span>
					</div>
					{isOpen &&
						conversation.cases.map((each) => (
							<div className="wave-folded-line case" key={each.case}>
								<code>{each.case}</code>
								<span>{each.label}</span>
							</div>
						))}
				</div>
			))}
		</div>
	);
}

/** `12 cases · show`, pressed: `12 cases · hide`. */
function FoldButton(props: {
	cases: number;
	isOpen: boolean;
	onFold: () => void;
}) {
	return (
		<button
			type="button"
			className="wave-fold"
			aria-expanded={props.isOpen}
			onClick={props.onFold}
		>
			{countOf(props.cases, "case")} · {props.isOpen ? "hide" : "show"}
		</button>
	);
}

/** The waves a stop or a quick look left, one band for them all, their conversations folded under it. */
export function NotReplayedBand({
	waves,
	round,
	version,
	conversations,
}: {
	waves: readonly WaveView[];
	round: RoundView;
	version: string;
	conversations: readonly LabelledConversation[];
}) {
	const [isOpen, setOpen] = useState(false);
	const [first, last] = [waves[0]?.wave ?? 0, waves.at(-1)?.wave ?? 0];
	const span = first === 0 ? `wave 0–${last}` : waveSpanOf(first, last);
	const cases = conversations.reduce((sum, each) => sum + each.cases.length, 0);
	const replays = waves.reduce(
		(sum, wave) => sum + wave.replays.of - wave.replays.done,
		0,
	);
	const judgments = waves.reduce(
		(sum, wave) => sum + wave.judgments.of - wave.judgments.done,
		0,
	);
	const minutes = waves.reduce((sum, wave) => sum + (wave.minutes ?? 0), 0);
	// after a quick look a plain try goes on from it; after a stop only --full does (sequential-testing#D6)
	const line = round.quick
		? `gbench try ${version}`
		: `gbench try ${version} --full`;
	return (
		<>
			<div
				className="wave-band"
				id={waveBandIdOf("not replayed")}
				tabIndex={-1}
				data-component="NotReplayedBand"
			>
				<NoiseTip
					className="wave-band-head"
					tip={{
						title: `Not replayed · ${span}`,
						rows: [
							[
								"conversations",
								`${conversations.length}: ${conversations.map((each) => each.label).join(", ")}`,
							],
							["replays", `${replays} not sent, none billed`],
							["judgments", String(judgments)],
							...(minutes ? [["time", `about ${minutes} min`] as const] : []),
						],
						says: [
							round.quick
								? `The round stopped after the quick look (--quick). A later round of ${version} adds them, reusing it.`
								: "a later round can add them",
						],
						commands: [line],
					}}
				>
					<b>Not replayed</b> · {span} ·{" "}
					{countOf(conversations.length, "conversation")}
				</NoiseTip>
				<span className="wave-band-end">
					<span>a later round can add them</span>
					<NoiseTip
						className="wave-copy"
						label={`Copy ${line}`}
						tip={{ title: "optional", commands: [line] }}
					>
						<code>{line}</code> ⧉
					</NoiseTip>
					<FoldButton
						cases={cases}
						isOpen={isOpen}
						onFold={() => setOpen(!isOpen)}
					/>
				</span>
			</div>
			<FoldedConversations conversations={conversations} isOpen={isOpen} />
		</>
	);
}

/** The conversations held back for finish, folded: try never reads them. */
export function HeldBackBand({
	conversations,
}: {
	conversations: readonly LabelledConversation[];
}) {
	const [isOpen, setOpen] = useState(false);
	const cases = conversations.reduce((sum, each) => sum + each.cases.length, 0);
	return (
		<>
			<div className="wave-band" data-component="HeldBackBand">
				<NoiseTip
					className="wave-band-head"
					tip={{
						title: "Held back · for the confirmation",
						rows: [
							[
								"conversations",
								`${conversations.length}: ${conversations.map((each) => each.label).join(", ")}`,
							],
							["cases", String(cases)],
						],
						says: [
							"try never reads them. Only gbench finish does, once a version reads better, and it says only confirmed or not confirmed.",
						],
					}}
				>
					<b>Held back</b> · {countOf(conversations.length, "conversation")} ·{" "}
					{countOf(cases, "case")}
				</NoiseTip>
				<span className="wave-band-end">
					<span>
						read only by <code>gbench finish</code>
					</span>
					<FoldButton
						cases={cases}
						isOpen={isOpen}
						onFold={() => setOpen(!isOpen)}
					/>
				</span>
			</div>
			<FoldedConversations conversations={conversations} isOpen={isOpen} />
		</>
	);
}
