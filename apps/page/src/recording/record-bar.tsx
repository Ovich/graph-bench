// The Record switch in the top bar (recording#D1, prototype `record-toggle`): one button, a switch whose knob says it.
// Red, "recording" while the bench records (click: stop); grey, "record" when off (click: start). It is the same
// switch as `gbench record on|off`. Beside it, the capture hooks' errors counted, the first one's words on hover (T101).
import type { RecordingSwitch } from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { useNow } from "../lib/clock";
import { sinceWords } from "../lib/local-time";

export function RecordBar(props: {
	recording: RecordingSwitch | undefined;
	/** The CLI's own recording line (T126): said under the switch, on or off (V4-7). */
	said?: string;
	disconnected: boolean;
}) {
	// the minute, for the recording's duration in the bar
	const now = useNow(15_000);
	// Pressed: the switch the page asked for, until the poll says the bench has it.
	const [asked, setAsked] = useState<boolean>();
	const on = props.recording?.on ?? false;
	useEffect(() => {
		if (asked === on) setAsked(undefined);
	}, [asked, on]);
	const press = async () => {
		const next = !on;
		setAsked(next);
		try {
			await fetch(`/api/record/${next ? "on" : "off"}`, {
				method: "POST",
				headers: { "content-type": "application/json" },
			});
		} catch {
			setAsked(undefined);
		}
	};
	return (
		<div className="recbar" data-testid="record-bar">
			<button
				type="button"
				className={on ? "rectog on" : "rectog"}
				data-component="record-toggle"
				data-testid="record-toggle"
				role="switch"
				aria-checked={on}
				aria-label="recording"
				title={
					on
						? "recording runs of these graphs: press to stop"
						: "record: every run of these graphs is kept until you press it again, by the page"
				}
				disabled={props.disconnected || asked !== undefined}
				onClick={press}
			>
				<span className={on ? "recsw on" : "recsw"} />
				<span className="rect" data-testid="recording-state">
					{on ? (
						<>
							recording{" "}
							<span className="f">
								{sinceWords(props.recording?.since, now)}
							</span>
						</>
					) : (
						"record"
					)}
				</span>
			</button>
			{/* T121: the CLI's own line, the app gone said as gone (no hooked app running); off, the rec kept last (V4-7) */}
			{props.said && (
				<div className="recline f" data-testid="recording-line">
					{props.said}
				</div>
			)}
			{props.recording?.hookErrors && (
				<span
					className="rechookerr"
					data-testid="hook-errors"
					role="status"
					title={`last: ${props.recording.hookErrors.last}`}
				>
					hook error ×{props.recording.hookErrors.count}
				</span>
			)}
			{/* ×910: an older hook's errors, from before the build loaded now: folded, quiet, never red */}
			{props.recording?.hookErrorsEarlier && (
				<span
					className="rechookold f"
					data-testid="hook-errors-earlier"
					title={`last: ${props.recording.hookErrorsEarlier.last}`}
				>
					hook errors: {props.recording.hookErrorsEarlier.count} before{" "}
					{props.recording.hookErrorsEarlier.before}
					{props.recording.hookErrors ? "" : ", none since"}
				</span>
			)}
		</div>
	);
}

/** Recording off (recording#D3, prototype `not-recording`): the bench keeps no new run. */
export function NotRecordingBanner(props: { keptBefore: boolean }) {
	return (
		<div
			className="banner"
			role="status"
			data-component="not-recording"
			data-testid="not-recording"
		>
			<span className="sonar sm">
				<i />
			</span>{" "}
			not recording · click <b>record</b> or ask the agent
			{props.keptBefore ? " · what you see is the recordings already kept" : ""}
		</div>
	);
}
