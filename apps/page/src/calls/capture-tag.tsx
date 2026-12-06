// Where a model call's request comes from (field-017#D2, D7): a tag in the call's header and on every Calls row, a
// closed union, each source its label and tone.
import type { CallCapture } from "@graph-bench/contracts";

const TONE_OF: Record<CallCapture, string> = {
	exact: "captured",
	stream: "uncaptured",
	state: "uncaptured",
};

/** The labels of field-017#D7, on every call row and call view. */
export const CAPTURE_LABEL_OF: Record<CallCapture, string> = {
	exact: "exact",
	stream: "from stream (tools, tool_choice, thinking unknown)",
	state: "from state (no request)",
};

const TITLE_OF: Record<CallCapture, string> = {
	exact:
		"the request and the response are the bytes that went, as the hook saw them",
	stream:
		"only what the run's stream carries: the request's tools, tool_choice and thinking are not known",
	state: "only what the run's state carries: no request",
};

export function CaptureTag(props: { capture: CallCapture | undefined }) {
	const { capture } = props;
	if (!capture) return null;
	return (
		<span
			className={`tg cap ${TONE_OF[capture]}`}
			title={TITLE_OF[capture]}
			data-testid="capture-tag"
		>
			{CAPTURE_LABEL_OF[capture]}
		</span>
	);
}
