// What a case is, at a glance (sequential-testing §4.1 item 6, prototype CaseLabel and ConversationHead): under each case's
// id its business case on one line, its tip the input whole, the original's recorded output shortened and the
// conversation, a click opening the case at its first pair; over each conversation's cases its heading, the scenario, its
// turns and when it was recorded.
import type { CaseSummary, ComparisonDetail } from "@graph-bench/contracts";
import { countOf } from "../lib/amount-words";
import { NoiseTip, type NoiseTipSays } from "../lib/noise-tip";

/** A conversation's head as the comparison gives it. */
export type ConversationHeading = NonNullable<
	ComparisonDetail["conversationHeads"]
>[number];

/** `20 Dec`. */
const recordedDayOf = (at: string): string =>
	new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

type TipRow = readonly [string, string];

/** A case label's tip: the input whole, the original's recorded output shortened, the conversation and its turns; with
 * `Open the case →` when one of its pairs is replayed. */
export function caseLabelTipOf({
	name,
	summary,
	conversation,
	open,
}: {
	name: string;
	summary?: CaseSummary;
	conversation?: Pick<ConversationHeading, "key" | "turns">;
	open?: () => void;
}): NoiseTipSays {
	const rows: TipRow[] = [
		...(summary?.input ? [["input", `“${summary.input}”`] as const] : []),
		...(summary?.recordedOutput
			? [["recorded output", summary.recordedOutput] as const]
			: []),
		...(conversation
			? [
					[
						"conversation",
						conversation.turns === undefined
							? conversation.key
							: `${conversation.key} · ${countOf(conversation.turns, "turn")}`,
					] as const,
				]
			: []),
	];
	return {
		title: summary?.label || name,
		rows,
		...(open ? { act: { words: "Open the case →", onAct: open } } : {}),
	};
}

/** A case's business case under its id; empty, it keeps the head's second line. A click or Enter opens the case at
 * `firstPair`, when one of its pairs is replayed; on touch the first tap shows the tip. */
export function CaseLabel({
	name,
	summary,
	conversation,
	firstPair,
	onOpen,
}: {
	name: string;
	summary?: CaseSummary;
	conversation?: Pick<ConversationHeading, "key" | "turns">;
	/** Its first replayed pair; none while none is. */
	firstPair?: string;
	onOpen: (pair: string) => void;
}) {
	const label = summary?.label ?? "";
	const open = firstPair === undefined ? undefined : () => onOpen(firstPair);
	return (
		<NoiseTip
			className="xp-case-label"
			component="CaseLabel"
			label={open ? `${label || name}. Open the case` : label || name}
			tip={caseLabelTipOf({
				name,
				...(summary ? { summary } : {}),
				...(conversation ? { conversation } : {}),
				...(open ? { open } : {}),
			})}
			{...(open ? { onPress: open } : {})}
		>
			{label}
		</NoiseTip>
	);
}

/** A conversation's heading, after its scenario: ` · 9 turns · recorded 20 Dec`. */
export function conversationHeadWordsOf(
	head: Pick<ConversationHeading, "turns" | "recordedAt">,
): string {
	const turns =
		head.turns === undefined ? "" : ` · ${countOf(head.turns, "turn")}`;
	const recorded = head.recordedAt
		? ` · recorded ${recordedDayOf(head.recordedAt)}`
		: "";
	return `${turns}${recorded}`;
}

/** A conversation's heading over its cases: `Hotel receptionist moving to front-office manager · 9 turns · recorded 20 Dec`;
 * its tip the id, turns, when recorded and its cases. */
export function ConversationHead({ head }: { head: ConversationHeading }) {
	const rows: TipRow[] = [
		["conversation", head.key],
		...(head.turns === undefined ? [] : [["turns", `${head.turns}`] as const]),
		...(head.recordedAt
			? [["recorded", recordedDayOf(head.recordedAt)] as const]
			: []),
		["cases", `${head.cases.length}`],
	];
	return (
		<NoiseTip
			className="xp-conversation-head"
			component="ConversationHead"
			tip={{ title: head.label, rows }}
		>
			<b>{head.label}</b>
			<span className="xp-conversation-turns">
				{conversationHeadWordsOf(head)}
			</span>
		</NoiseTip>
	);
}
