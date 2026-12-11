// A call's two bars (prototype `cache-prompt-bar`, `cache-phase-bar`). The prompt bar: its input from the same left
// edge, to scale by tokens, read · written · not cached, so a shared prefix lines up down the rows. The phase bar: one call on the run's clock: prompt read, shaded read · written · not cached from its usage,
// then answering, from the times the stream gave; each of the call's cache markers a 1 px line where it sits in its
// prompt. A phase the stream did not time is not drawn: a call with no first token is one prompt-read span to its end.
import type { CacheCall, Timing } from "@graph-bench/contracts";
import { tokensOf } from "../lib/amount-words";

/** The run's clock: its first send and its span, in ms. */
export interface RunClock {
	fromMs: number;
	spanMs: number;
	latestMs: number;
}

export function clockOf(calls: CacheCall[]): RunClock | undefined {
	const timings = calls.flatMap((call) => (call.timing ? [call.timing] : []));
	if (timings.length === 0) return undefined;
	const fromMs = Math.min(...timings.map((timing) => timing.sentMs));
	const latestMs = Math.max(
		...timings.flatMap((timing) =>
			[
				timing.sentMs,
				timing.firstContentMs,
				timing.firstTextMs,
				timing.endedMs,
			].filter((ms): ms is number => ms !== undefined),
		),
	);
	return { fromMs, latestMs, spanMs: latestMs - fromMs || 1 };
}

const secondsOf = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** `system`, `tools`, `message 3` from a block's address. */
function whereOf(address: string): string {
	const message = address.match(/^messages\[(\d+)\]/);
	if (message) return `message ${Number(message[1]) + 1}`;
	return address.startsWith("tools")
		? "tools"
		: address.split("[")[0] || address;
}

interface PlacedMarker {
	/** Its place in the call's input, 0 to 1. */
	at: number;
	where: string;
	/** True where the usage pins it: the end of the read, the end of the write; else placed by its blocks' size. */
	exact: boolean;
}

/** Each marker's place in the input. The usage pins two: the one nearest the read's end sits at
 * `cache_read_input_tokens`, the next nearest the write's end at read + written; the others fall between those
 * anchors in proportion to their blocks' characters, so no marker leaves its segment. */
function markersOf(call: CacheCall): PlacedMarker[] {
	const chars = call.blocks.reduce((sum, block) => sum + block.chars, 0);
	if (chars === 0) return [];
	const marks = call.markers
		.flatMap((marker) => {
			const block = call.blocks[marker.block];
			if (!block) return [];
			const upTo = call.blocks
				.slice(0, marker.block + 1)
				.reduce((sum, each) => sum + each.chars, 0);
			return [{ f: upTo / chars, where: whereOf(block.address) }];
		})
		.sort((a, b) => a.f - b.f);
	const input = inputOf(call);
	// anchors: [index of the marker or -1, its char fraction, its place in the input]
	const anchors: [number, number, number][] = [[-1, 0, 0]];
	const pin = (boundary: number) => {
		if (boundary <= 0 || boundary >= input) return;
		const last = anchors[anchors.length - 1] as [number, number, number];
		let best = -1;
		marks.forEach((mark, at) => {
			if (at <= last[0]) return;
			const bestMark = marks[best];
			if (
				!bestMark ||
				Math.abs(mark.f - boundary / input) <
					Math.abs(bestMark.f - boundary / input)
			)
				best = at;
		});
		const chosen = marks[best];
		if (chosen) anchors.push([best, chosen.f, boundary / input]);
	};
	if (input > 0) {
		pin(call.read ?? 0);
		pin((call.read ?? 0) + (call.written ?? 0));
	}
	anchors.push([marks.length, 1, 1]);
	return marks.map((mark, index) => {
		const pinned = anchors.find((anchor) => anchor[0] === index);
		if (pinned) return { at: pinned[2], where: mark.where, exact: true };
		const after = anchors.findIndex((anchor) => anchor[0] > index);
		const [, f0, at0] = anchors[after - 1] as [number, number, number];
		const [, f1, at1] = anchors[after] as [number, number, number];
		const at = f1 > f0 ? at0 + ((mark.f - f0) / (f1 - f0)) * (at1 - at0) : at0;
		return { at, where: mark.where, exact: false };
	});
}

const OUTCOME_WORDS: Record<CacheCall["outcome"], string> = {
	read: "read the cache",
	written: "wrote the cache",
	plain: "not cached",
	"double write": "double write",
	failed: "failed",
	"no usage": "no usage",
};

const inputOf = (call: CacheCall) =>
	(call.read ?? 0) + (call.written ?? 0) + (call.plain ?? 0);

/** The largest input among the calls: the prompt bars' full width. */
export const widestInputOf = (calls: CacheCall[]) =>
	Math.max(1, ...calls.map(inputOf));

function MarkerLines(props: { marks: PlacedMarker[]; width: number }) {
	return props.marks.map((mark) => (
		<b
			key={`${mark.where}:${mark.at}`}
			className="mk"
			style={{ left: `${mark.at * props.width}%` }}
			title={`cache marker · ${mark.where}${mark.exact ? "" : " (≈)"}`}
			data-testid="cache-marker"
		/>
	));
}

/** `calls` view: the call's input from the left edge, its width its tokens against the widest. */
export function PromptBar(props: {
	call: CacheCall;
	widest: number;
	notes: string[];
}) {
	const { call } = props;
	const width = Math.max(0.8, (inputOf(call) / props.widest) * 100);
	const marks = markersOf(call);
	const title = [
		call.path.join(" › "),
		OUTCOME_WORDS[call.outcome],
		`${tokensOf(inputOf(call))} input tokens: read ${tokensOf(call.read)} · written ${tokensOf(call.written)} · not cached ${tokensOf(call.plain)}`,
		marks.length
			? `${marks.length} cache marker${marks.length > 1 ? "s" : ""}`
			: "",
		call.cause ?? "",
		call.error ?? "",
		...props.notes,
	]
		.filter(Boolean)
		.join(" · ");
	return (
		<i
			className={`phase-bar o-${call.outcome.replace(" ", "-")}`}
			data-component="cache-prompt-bar"
			data-testid="prompt-bar"
			title={title}
		>
			<span style={{ left: 0, width: `${width}%` }}>
				<b className="rd" style={{ flexGrow: call.read ?? 0 }} />
				<b className="wr" style={{ flexGrow: call.written ?? 0 }} />
				<b className="pl" style={{ flexGrow: call.plain ?? 1 }} />
			</span>
			<MarkerLines marks={marks} width={width} />
		</i>
	);
}

export function PhaseBar(props: {
	call: CacheCall;
	clock: RunClock;
	/** Findings on this call: a double write, a rule broken, said in its tooltip. */
	notes: string[];
}) {
	const { call, clock } = props;
	const timing = call.timing;
	if (!timing)
		return <i className="phase-bar" data-component="cache-phase-bar" />;
	const at = (ms: number) => ((ms - clock.fromMs) / clock.spanMs) * 100;
	const end = timing.endedMs ?? clock.latestMs;
	const firstChunk = firstChunkOf(timing);
	const promptEnd = firstChunk ?? end;
	const total = end - timing.sentMs || 1;
	const promptShare = (promptEnd - timing.sentMs) / total;
	const marks = markersOf(call);
	const title = [
		call.path.join(" › "),
		OUTCOME_WORDS[call.outcome],
		`sent +${((timing.sentMs - clock.fromMs) / 1000).toFixed(2)} s`,
		firstChunk === undefined
			? `not streamed · took ${secondsOf(end - timing.sentMs)}`
			: `prompt read ${secondsOf(promptEnd - timing.sentMs)}`,
		`read ${tokensOf(call.read)} · written ${tokensOf(call.written)} · not cached ${tokensOf(call.plain)}`,
		firstChunk === undefined ? "" : `answering ${secondsOf(end - firstChunk)}`,
		marks.length
			? `${marks.length} cache marker${marks.length > 1 ? "s" : ""}`
			: "",
		call.cause ?? "",
		call.error ?? "",
		...props.notes,
	]
		.filter(Boolean)
		.join(" · ");
	return (
		<i
			className={`phase-bar o-${call.outcome.replace(" ", "-")}`}
			data-component="cache-phase-bar"
			data-testid="phase-bar"
			title={title}
		>
			<span
				style={{
					left: `${at(timing.sentMs)}%`,
					width: `${Math.max(at(end) - at(timing.sentMs), 0.8)}%`,
				}}
			>
				<b className="pr" style={{ flexGrow: promptEnd - timing.sentMs || 1 }}>
					<b className="rd" style={{ flexGrow: call.read ?? 0 }} />
					<b className="wr" style={{ flexGrow: call.written ?? 0 }} />
					<b className="pl" style={{ flexGrow: call.plain ?? 1 }} />
				</b>
				{firstChunk !== undefined && (
					<b className="an" style={{ flexGrow: end - firstChunk }} />
				)}
				<MarkerLines marks={marks} width={promptShare * 100} />
			</span>
		</i>
	);
}

/** The first chunk the stream gave: the end of the prompt read. */
function firstChunkOf(timing: Timing): number | undefined {
	const chunks = [
		timing.firstContentMs,
		timing.firstThinkingMs,
		timing.firstTextMs,
	].filter((ms): ms is number => ms !== undefined);
	return chunks.length ? Math.min(...chunks) : undefined;
}
