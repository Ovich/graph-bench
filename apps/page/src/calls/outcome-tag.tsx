// A model call's cache outcome as a tag (cost-cache#D15, #D21, prototype v17 `trace()`): `read <n>`, `written <n>`,
// `double write`; a closed union, each outcome its tone and words. The Calls rows and the Cache tool show the same tag.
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
	/** Said elsewhere on a Calls row (its state tag), or nothing to say there. */
	quietOnRow: boolean;
}

function lookOf(call: OutcomeOfCall, outcome: Outcome): OutcomeLook {
	switch (outcome) {
		case "read":
			return {
				tone: "read",
				words: `read ${tokensOf(call.read)}`,
				quietOnRow: false,
			};
		case "written":
			return {
				tone: "written",
				words: `written ${tokensOf(call.written)}`,
				quietOnRow: false,
			};
		case "double write":
			return { tone: "err", words: outcome, quietOnRow: false };
		case "failed":
			return { tone: "err", words: outcome, quietOnRow: true };
		case "plain":
		case "no usage":
			return { tone: "", words: outcome, quietOnRow: true };
		default: {
			const unknownOutcome: never = outcome;
			throw new Error(`an unknown outcome: ${String(unknownOutcome)}`);
		}
	}
}

/** `onRow`: on a Calls row, which says answering and failed with its own state tag. */
export function OutcomeTag(props: { call: OutcomeOfCall; onRow?: boolean }) {
	const { call } = props;
	if (isLiveRow(call))
		return props.onRow ? null : <span className="tg waiting">answering…</span>;
	if (!call.outcome) return null;
	const look = lookOf(call, call.outcome);
	if (props.onRow && look.quietOnRow) return null;
	return (
		<span className={`tg ${look.tone}`} data-testid="cache-outcome">
			{look.words}
		</span>
	);
}
