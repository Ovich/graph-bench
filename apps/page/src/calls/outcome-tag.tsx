// A model call's cache outcome as a tag (cost-cache#D15, #D21, prototype v17 `trace()`): `read <n>`, `written <n>`,
// `double write`; a closed union, each outcome its tone and words. The Cache tool shows it.
import {
	type CallState,
	isLiveRow,
	type Outcome,
} from "@graph-bench/contracts";
import { tokensOf } from "../lib/amount-words";

export interface OutcomeOfCall {
	state: CallState;
	outcome?: Outcome | null;
	read?: number | null;
	written?: number | null;
}

interface OutcomeLook {
	tone: string;
	words: string;
}

function lookOf(call: OutcomeOfCall, outcome: Outcome): OutcomeLook {
	switch (outcome) {
		case "read":
			return {
				tone: "read",
				words: `read ${tokensOf(call.read)}`,
			};
		case "written":
			return {
				tone: "written",
				words: `written ${tokensOf(call.written)}`,
			};
		case "double write":
			return { tone: "err", words: outcome };
		case "failed":
			return { tone: "err", words: outcome };
		case "plain":
		case "no usage":
			return { tone: "", words: outcome };
		default: {
			const unknownOutcome: never = outcome;
			throw new Error(`an unknown outcome: ${String(unknownOutcome)}`);
		}
	}
}

/** The Cache tool's tag; a Calls row carries none (prototype `call-row`), its cache cell says read and written. */
export function OutcomeTag(props: { call: OutcomeOfCall }) {
	const { call } = props;
	if (isLiveRow(call)) return <span className="tg waiting">answering…</span>;
	if (!call.outcome) return null;
	const look = lookOf(call, call.outcome);
	return (
		<span className={`tg ${look.tone}`} data-testid="cache-outcome">
			{look.words}
		</span>
	);
}
