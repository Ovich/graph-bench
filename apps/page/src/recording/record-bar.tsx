// The Record switch in the top bar (recording#D1, prototype `sonar-dot`, `record-button`): a red sonar dot with its ring
// while the bench records, grey with "not recording" when off; the button is the same switch as `gbench record on|off`.
import type { RecordingSwitch } from "@graph-bench/contracts";
import { useEffect, useState } from "react";

/** `12 min` since the recording started, `<1 min` in its first minute. */
function sinceWords(since: string | undefined, now: number): string {
	if (!since) return "";
	const minutes = Math.floor((now - Date.parse(since)) / 60_000);
	if (minutes < 1) return "<1 min";
	return minutes < 60
		? `${minutes} min`
		: `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** The minute, for the recording's duration in the bar. */
function useNow(): number {
	const [now, setNow] = useState(Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 15_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}

export function RecordBar(props: {
	recording: RecordingSwitch | undefined;
	disconnected: boolean;
}) {
	const now = useNow();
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
			await fetch(`/api/record/${next ? "on" : "off"}`, { method: "POST" });
		} catch {
			setAsked(undefined);
		}
	};
	return (
		<div className="recbar" data-testid="record-bar">
			<span
				className={on ? "sonar on" : "sonar"}
				data-component="sonar-dot"
				data-testid="sonar-dot"
				title={
					on
						? "recording: every run of this project is kept"
						: "not recording: runs are not kept"
				}
			>
				<i />
			</span>
			<span className="rect" data-testid="recording-state">
				{on ? (
					<>
						recording{" "}
						<span className="f">{sinceWords(props.recording?.since, now)}</span>
					</>
				) : (
					<span className="f">not recording</span>
				)}
			</span>
			<button
				type="button"
				className={on ? "recbtn stop" : "recbtn"}
				data-component="record-button"
				data-testid="record-button"
				title="the same switch as gbench record on|off"
				disabled={props.disconnected || asked !== undefined}
				onClick={press}
			>
				{on ? "■ Stop" : "● Record"}
			</button>
		</div>
	);
}

/** Recording off (recording#D3, prototype `not-recording`): the bench keeps nothing new. */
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
			not recording · press <b>● Record</b> or ask the agent
			{props.keptBefore ? " · what you see is the recordings already kept" : ""}
		</div>
	);
}
