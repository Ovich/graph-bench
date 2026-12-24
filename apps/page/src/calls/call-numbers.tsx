// Model calls named in another page's line: each number opens its call; a failed one says so.
import type { CallRow } from "@graph-bench/contracts";
import { useState } from "react";
import { countOf } from "../lib/amount-words";
import "./call-numbers.css";

export function CallNumbers(props: {
	calls: CallRow[];
	/** Made by this task or by one that ran beside it: not known which. */
	maybe?: boolean;
	/** Said before the numbers, where the line holds other links. */
	named?: boolean;
	/** The call opened on the pages that list calls. */
	picked?: string;
	most?: number;
	onOpen: (number: string) => void;
}) {
	const [whole, setWhole] = useState(false);
	const { calls, most = 4 } = props;
	const at = calls.findIndex((call) => call.number === props.picked);
	const shown = whole
		? calls
		: calls.filter((_, index) => index < most || index === at);
	if (calls.length === 0) return null;
	return (
		<span
			className="callnos"
			data-testid="call-numbers"
			title={
				props.maybe
					? "made by this task or by one of its step that ran beside it: what the page gets does not say which"
					: undefined
			}
		>
			{props.maybe && <small>maybe</small>}
			{props.named && <small>{calls.length === 1 ? "call" : "calls"}</small>}
			{shown.map((call) => (
				<button
					type="button"
					key={call.seq}
					className={`${call.state === "failed" ? "failed" : ""}${call.number === props.picked ? " on" : ""}`}
					title={`open model call ${call.number}${call.state === "failed" ? `, failed: ${call.error ?? ""}` : ""}`}
					onClick={() => call.number && props.onOpen(call.number)}
				>
					{call.number}
					{call.state === "failed" && " failed"}
				</button>
			))}
			{calls.length > shown.length && (
				<button
					type="button"
					className="rest"
					title={`show all ${countOf(calls.length, "call")}`}
					onClick={() => setWhole(true)}
				>
					+{calls.length - shown.length}
				</button>
			)}
		</span>
	);
}
