// The Record switch in the top bar (recording#D1, prototype `record-toggle`): one button, a switch whose knob says it.
// Red, "recording" while the bench records (click: stop); grey, "record" when off (click: start). It is the same
// switch as `gbench record on|off`. Beside it, the errors of the recorder that runs now (T101).
import type { RecordingSwitch } from "@graph-bench/contracts";
import { useEffect, useState } from "react";
import { countOf } from "../lib/amount-words";
import { useNow } from "../lib/clock";
import { momentWordsOf, sinceWords } from "../lib/local-time";

const OFF_WORDS =
	"Nothing new is kept. Press to record the runs of these graphs.";

/** What the switch says on hover while it is on; an older recorder's errors are told here alone. */
function recordingWordsOf(
	recording: RecordingSwitch | undefined,
	now: number,
): string {
	const since = recording?.since;
	const earlier = recording?.hookErrorsEarlier;
	return [
		`Recording the runs of these graphs, in every checkout${since ? `, for ${sinceWords(since, now)}, since ${momentWordsOf(since)}` : ""}. Press to stop.`,
		...(earlier
			? [
					`${countOf(earlier.count, "error")} came from an earlier version of the recorder${recording?.hookErrors ? "" : ", none since"}.`,
				]
			: []),
	].join("\n");
}

export function RecordBar(props: {
	recording: RecordingSwitch | undefined;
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
				title={on ? recordingWordsOf(props.recording, now) : OFF_WORDS}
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
			{props.recording?.hookErrors && (
				<span
					className="rechookerr"
					data-testid="hook-errors"
					role="status"
					title={`last: ${props.recording.hookErrors.last}`}
				>
					{countOf(props.recording.hookErrors.count, "recording error")}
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
