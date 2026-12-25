// What went wrong while runs were recorded (T101): nothing while nothing did.
import type { RecordingSwitch } from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";

export function RecorderErrors(props: {
	recording:
		| Pick<RecordingSwitch, "hookErrors" | "hookErrorsEarlier">
		| undefined;
}) {
	const { hookErrors: now, hookErrorsEarlier: earlier } = props.recording ?? {};
	if (!now && !earlier) return null;
	const earlierWords =
		earlier &&
		`${countOf(earlier.count, "error")} came from an earlier version of the recorder${now ? "" : ", none since"}.`;
	return (
		<span
			className={now ? "rechookerr" : "rechookerr earlier"}
			data-testid="hook-errors"
			role="status"
			title={[now && `last: ${now.last}`, earlierWords]
				.filter(Boolean)
				.join("\n")}
		>
			⚠{" "}
			<span>
				{now
					? countOf(now.count, "recording error")
					: countOf(earlier?.count ?? 0, "earlier recording error")}
			</span>
		</span>
	);
}
