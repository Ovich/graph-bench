// LiveNow (doc 1374): the header line's right end, before the budget corner, in every place: how many runs record now
// across every graph, or that recording is on with none, or off. A click opens Now.
import { Live } from "../lib/pulse";
import "./live-now.css";

/** The entry's words by state: long beside the budget, short at phone width, and its tooltip. */
export function liveNowWordsOf(
	liveCount: number,
	isRecording: boolean,
): { long: string; short: string; tip: string } {
	if (liveCount > 0)
		return {
			long: `${liveCount} ${liveCount === 1 ? "run" : "runs"} live`,
			short: String(liveCount),
			tip: `${liveCount} ${liveCount === 1 ? "run" : "runs"} recording now, across every graph. Click: Now, every run by turn, the newest on top.`,
		};
	if (isRecording)
		return {
			long: "recording on · no run right now",
			short: "rec",
			tip: "Recording is on: the next run of a served graph appears in Now. Start one from your app, or gbench run <graph>.",
		};
	return {
		long: "recording off",
		short: "off",
		tip: "Runs aren't kept now. Turn recording on with the switch in the rail, or gbench record on.",
	};
}

export function LiveNow(props: {
	liveCount: number;
	isRecording: boolean;
	onOpenNow: () => void;
}) {
	const words = liveNowWordsOf(props.liveCount, props.isRecording);
	const isLive = props.liveCount > 0;
	return (
		<button
			type="button"
			className={isLive ? "live-now" : "live-now quiet"}
			data-testid="live-now"
			data-component="LiveNow"
			title={words.tip}
			onClick={props.onOpenNow}
		>
			{isLive ? (
				<Live />
			) : (
				<span
					className={props.isRecording ? "still rec" : "still"}
					aria-hidden="true"
				/>
			)}
			<span className="live-now-long">{words.long}</span>
			<span className="live-now-short">{words.short}</span>
		</button>
	);
}
