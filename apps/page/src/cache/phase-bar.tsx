// One call on the run's clock (prototype `cache-phase-bar`): prompt read, shaded read · written · not cached from its usage,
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

/** Each marker's place in the prompt, 0 to 1, by the characters of the blocks up to and with its block. */
function markersOf(call: CacheCall): { at: number; where: string }[] {
	const total = call.blocks.reduce((sum, block) => sum + block.chars, 0);
	if (total === 0) return [];
	return call.markers.flatMap((marker) => {
		const block = call.blocks[marker.block];
		if (!block) return [];
		const upTo = call.blocks
			.slice(0, marker.block + 1)
			.reduce((sum, each) => sum + each.chars, 0);
		return [{ at: upTo / total, where: whereOf(block.address) }];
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
		`prompt read ${secondsOf(promptEnd - timing.sentMs)}: read ${tokensOf(call.read)} · written ${tokensOf(call.written)} · not cached ${tokensOf(call.plain)}`,
		firstChunk === undefined
			? "no first token timed"
			: `answering ${secondsOf(end - firstChunk)}`,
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
				{marks.map((mark) => (
					<b
						key={`${mark.where}:${mark.at}`}
						className="mk"
						style={{ left: `${mark.at * promptShare * 100}%` }}
						title={`cache marker · ${mark.where}`}
						data-testid="cache-marker"
					/>
				))}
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
