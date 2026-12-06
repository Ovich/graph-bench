// "When each call ran" (cost-cache#D5, #D31, one-design#D1): one row per call, its lane sent · prompt read · thinking ·
// answering · ended, from the times the stream gave (G3-D16); a call still answering is drawn to the latest time known and
// says "answering…".
import { type CacheCall, isLiveRow, type Timing } from "@graph-bench/contracts";
import { DevHead, DevLine, type useOpenRows } from "../lib/dev-tool";
import { TIMELINE_STEPS_MS } from "./consts";

const TIMELINE_COLUMNS = "44px minmax(160px,1fr) minmax(300px,3fr) 64px 64px";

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

export function CallTimeline(props: {
	calls: CacheCall[];
	address: string;
	open: ReturnType<typeof useOpenRows>;
}) {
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
			<div className="dt-section">
				when each call ran
				<span className="f">
					sent · prompt read · thinking · answering · ended, on the run's clock
				</span>
			</div>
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
			<DevHead
				columns={TIMELINE_COLUMNS}
				names={["#", "node", `0 s → ${secondsOf(spanMs)}`, "r:sent", "r:took"]}
			/>
			<div
				className="dt-list"
				data-testid="cache-timeline"
				data-component="cache-timeline"
			>
				{timed.map(({ call, timing }) => (
					<DevLine
						key={call.call}
						id={`cache-t-${call.call}`}
						columns={TIMELINE_COLUMNS}
						address={`${props.address}/${call.call}:timing`}
						value={{ call: call.call, node: call.path, timing }}
						open={props.open.isOpen(`timing:${call.call}`)}
						onToggle={() => props.open.toggle(`timing:${call.call}`)}
						testId="timeline-lane"
						title={`${call.call} ${call.path.join(" › ")}: sent ${secondsOf(timing.sentMs - fromMs)}${timing.endedMs === undefined ? (isLiveRow(call) ? ", answering…" : "") : `, ended ${secondsOf(timing.endedMs - fromMs)}`}`}
					>
						<code className="f">{call.call}</code>
						<code className="dt-key">
							{call.path.join(" › ")}
							{isLiveRow(call) && (
								<span className="tg waiting">answering…</span>
							)}
						</code>
						<div className={`lane o-${call.outcome.replace(" ", "-")}`}>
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
						<code className="r">{`+${((timing.sentMs - fromMs) / 1000).toFixed(2)} s`}</code>
						<code className="r">
							{timing.endedMs === undefined
								? "—"
								: secondsOf(timing.endedMs - timing.sentMs)}
						</code>
					</DevLine>
				))}
			</div>
		</div>
	);
}
