// What goes wrong while runs are recorded (T101): nothing while nothing does. What an earlier version of the recorder
// left is `gbench doctor`'s to say.
import type { RecordingSwitch } from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";

export function RecorderErrors(props: {
	recording: Pick<RecordingSwitch, "hookErrors"> | undefined;
}) {
	const now = props.recording?.hookErrors;
	if (!now) return null;
	return (
		<details className="rechookerr" data-testid="hook-errors">
			<summary title={`last: ${now.last}`}>
				⚠ <span role="status">{countOf(now.count, "recording error")}</span>
			</summary>
			<p>{now.last}</p>
			{now.count > 1 && now.first !== now.last && <p>the first: {now.first}</p>}
		</details>
	);
}
