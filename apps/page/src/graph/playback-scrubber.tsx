// The playback (see-graph#D26, never "replay", #D8): one position per moment a task started, before and after the run. It
// names the moment on the run's clock and what started then; it counts nothing, a step being State's word.
import type { RunDetail } from "@graph-bench/contracts";
import { clockWords } from "../lib/clock";

export function PlaybackScrubber(props: {
	run: RunDetail;
	moments: number[];
	position: number;
	onMove: (position: number) => void;
}) {
	const last = props.moments.length - 1;
	const moment = props.moments[props.position] ?? 0;
	const started = [
		...new Set(
			props.run.tasks
				.filter((task) => Date.parse(task.startedAt) === moment)
				.map((task) => task.node),
		),
	];
	const words =
		props.position === 0
			? "before the first task"
			: props.position === last
				? props.run.endedAt
					? "the run as it ended"
					: "now: the run is running"
				: `at ${clockWords(moment - Date.parse(props.run.startedAt))}, ${started.join(", ")} starts`;
	return (
		<div
			className="scrubber"
			data-testid="playback-scrubber"
			data-component="graph-playback"
		>
			<span className="f">playback</span>
			<input
				type="range"
				min={0}
				max={last}
				value={props.position}
				aria-label="playback position"
				aria-valuetext={words}
				data-testid="playback-position"
				onChange={(event) => props.onMove(Number(event.target.value))}
			/>
			<span className="where" data-testid="playback-words">
				{words}
			</span>
		</div>
	);
}
