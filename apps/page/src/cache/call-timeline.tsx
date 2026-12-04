// "When each call ran" (cost-cache#D5, #D31): one lane per call, sent · prompt read · thinking · answering · ended, from
// the times the stream gave (G3-D16); a call still answering is drawn to the latest time known and says "answering…".
import { type CacheCall, isLiveRow, type Timing } from "@graph-bench/contracts";
import { TIMELINE_STEPS_MS } from "./consts";

interface Span {
	phase: "prompt-read" | "thinking" | "answering";
	from: number;
	to: number;
}

/** The lane's spans: prompt read to the first chunk, thinking to the first text, answering to the end. */
function spansOf(timing: Timing, latestMs: number): Span[] {
	const end = timing.endedMs ?? latestMs;
	const firstChunk =
		timing.firstThinkingMs ?? timing.firstTextMs ?? timing.firstContentMs;
	const answeringFrom = timing.firstTextMs ?? timing.firstContentMs;
	const spans: Span[] = [
		{ phase: "prompt-read", from: timing.sentMs, to: firstChunk ?? end },
	];
	if (timing.firstThinkingMs !== undefined)
		spans.push({
			phase: "thinking",
			from: timing.firstThinkingMs,
			to: timing.firstTextMs ?? end,
		});
	if (answeringFrom !== undefined)
		spans.push({ phase: "answering", from: answeringFrom, to: end });
	return spans.filter((span) => span.to > span.from);
}

const secondsOf = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export function CallTimeline(props: { calls: CacheCall[] }) {
	const timed = props.calls.flatMap((call) =>
		call.timing ? [{ call, timing: call.timing }] : [],
	);
	if (timed.length === 0) return null;
	const latestMs = Math.max(
		...timed.flatMap(({ timing }) =>
			[
				timing.sentMs,
				timing.firstContentMs,
				timing.firstTextMs,
				timing.endedMs,
			].filter((ms): ms is number => ms !== undefined),
		),
	);
	const fromMs = Math.min(...timed.map(({ timing }) => timing.sentMs));
	const spanMs = latestMs - fromMs || 1;
	const at = (ms: number) => ((ms - fromMs) / spanMs) * 100;
	const step =
		TIMELINE_STEPS_MS.find((each) => spanMs / each <= 6) ??
		TIMELINE_STEPS_MS[TIMELINE_STEPS_MS.length - 1] ??
		60_000;
	const ticks: number[] = [];
	for (let tick = 0; tick <= spanMs; tick += step) ticks.push(tick);
	return (
		<div data-testid="call-timeline">
			<h3>
				When each call ran
				<span className="h3n">
					sent · prompt read · thinking · answering · ended
				</span>
			</h3>
			<div className="legend-line">
				<span>
					<span className="k s-prompt-read" />
					prompt read
				</span>
				<span>
					<span className="k s-thinking" />
					thinking
				</span>
				<span>
					<span className="k s-answering" />
					answering
				</span>
			</div>
			<div className="tl">
				<div className="tl-axis">
					<span />
					<div className="ticks">
						{ticks.map((tick) => (
							<span key={tick} style={{ left: `${(tick / spanMs) * 100}%` }}>
								{secondsOf(tick)}
							</span>
						))}
					</div>
				</div>
				{timed.map(({ call, timing }) => (
					<div
						key={call.call}
						className={`tl-row o-${call.outcome.replace(" ", "-")}`}
						data-testid="timeline-lane"
						title={`${call.call} ${call.path.join(" › ")}: sent ${secondsOf(timing.sentMs - fromMs)}${timing.endedMs === undefined ? (isLiveRow(call) ? ", answering…" : "") : `, ended ${secondsOf(timing.endedMs - fromMs)}`}`}
					>
						<span className="lab">
							{call.call} {call.path.join(" › ")}
							{isLiveRow(call) && (
								<span className="tg waiting">answering…</span>
							)}
						</span>
						<div className="lane">
							{spansOf(timing, latestMs).map((span) => (
								<span
									key={span.phase}
									className={`s-${span.phase}`}
									style={{
										left: `${at(span.from)}%`,
										width: `${Math.max(at(span.to) - at(span.from), 0.3)}%`,
									}}
								/>
							))}
						</div>
					</div>
				))}
			</div>
		</div>
	);
}
