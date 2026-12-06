// The playback scrubber (see-graph#D26, never "replay", #D8): one position per task start, before and after the run.
import type { RunDetail } from "@graph-bench/contracts";

export function PlaybackScrubber(props: {
	run: RunDetail;
	moments: number[];
	position: number;
	onMove: (position: number) => void;
}) {
	const last = props.moments.length - 1;
	const moment = props.moments[props.position] ?? 0;
	const startedHere = props.run.tasks
		.filter((task) => new Date(task.startedAt).getTime() === moment)
		.map((task) => task.node);
	const words =
		props.position === 0
			? "before the run"
			: props.position === last
				? props.run.endedAt
					? "the run as it ended"
					: "now: the run is running"
				: `step ${props.position} of ${last - 1} · ${startedHere.join(", ")}`;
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
				data-testid="playback-position"
				onChange={(event) => props.onMove(Number(event.target.value))}
			/>
			<span className="where" data-testid="playback-words">
				{words}
			</span>
		</div>
	);
}
