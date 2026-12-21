// The Record switch in the top bar (recording#D1, prototype `record-toggle`): one button, the sonar dot itself. Red,
// pulsing, "recording" while the bench records (click: stop); grey, "record" when off (click: start). It is the same
// switch as `gbench record on|off`.
import type { RecordingSwitch } from "@graph-bench/contracts";
import { useEffect, useState } from "react";

/** `12 min` since the recording started, `<1 min` in its first minute. */
export function sinceWords(since: string | undefined, now: number): string {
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
	// the checkouts in use differ: neither on nor off, a press records in all of them
	const partly = props.recording?.partly;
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
			<button
				type="button"
				className={on || partly ? "rectog on" : "rectog"}
				data-component="record-toggle"
				data-testid="record-toggle"
				role="switch"
				aria-checked={on}
				aria-label={
					partly
						? `recording in ${partly.on} of ${partly.of} checkouts`
						: "recording"
				}
				title={
					on
						? "recording runs of these graphs: press to stop"
						: partly
							? `${partly.on} of ${partly.of} checkouts record: press to record all`
							: "record runs of these graphs"
				}
				disabled={props.disconnected || asked !== undefined}
				onClick={press}
			>
				<span className={on || partly ? "recsw on" : "recsw"} />
				<span className="rect" data-testid="recording-state">
					{on ? (
						<>
							recording{" "}
							<span className="f">
								{sinceWords(props.recording?.since, now)}
							</span>
						</>
					) : partly ? (
						<>
							recording{" "}
							<span className="f">
								{partly.on} of {partly.of}
							</span>
						</>
					) : (
						"record"
					)}
				</span>
			</button>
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
