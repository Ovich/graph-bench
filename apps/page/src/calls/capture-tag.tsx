// Whether the capture hook saw a model call (capture-hook#D8, US3, US4): a tag in the call's header and on its Calls
// row, a closed union, each state its tone. Words are the contract's, the CLI's `show` says the same.
import type { CallCapture } from "@graph-bench/contracts";

const TONE_OF: Record<CallCapture, string> = {
	exact: "captured",
	stream: "uncaptured",
	state: "uncaptured",
};

const TITLE_OF: Record<CallCapture, string> = {
	exact:
		"the request and the response are the bytes that went, as the hook saw them",
	stream:
		"only what the run's stream carries: the request's tools, tool_choice and thinking are not known",
	state: "only what the run's state carries: no request",
};

/** `onRow`: a Calls row keeps quiet about `not captured`, the state of every call while capture is off. */
export function CaptureTag(props: {
	capture: CallCapture | undefined;
	onRow?: boolean;
}) {
	const { capture } = props;
	if (!capture || (props.onRow && capture !== "exact")) return null;
	return (
		<span
			className={`tg cap ${TONE_OF[capture]}`}
			title={TITLE_OF[capture]}
			data-testid="capture-tag"
		>
			{capture}
		</span>
	);
}
