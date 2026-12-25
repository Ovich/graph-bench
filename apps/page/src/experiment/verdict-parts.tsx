// The small parts a result is drawn with: a state as a tag, a result as its mark.
import type { OverviewVerdict } from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { resultOf, toldOf } from "./verdict-figures";
import "./verdict-parts.css";

type TagTone = "ok" | "err" | "wait" | "plain";

export const Tag = (props: {
	tone?: TagTone;
	title?: string;
	children: ReactNode;
}) => (
	<span className={`xp-tag tone-${props.tone ?? "plain"}`} title={props.title}>
		{props.children}
	</span>
);

const EARLIER_RUBRIC = "earlier rubric";
const EARLIER_TIP = "Judged on the rubric as it was before it changed";

export const EarlierRubricTag = () => (
	<Tag title={EARLIER_TIP}>{EARLIER_RUBRIC}</Tag>
);

/** The same beside a column's head, over the figures it is said of. */
export const EarlierRubricPart = () => (
	<span className="on-part" title={EARLIER_TIP}>
		{" "}
		{EARLIER_RUBRIC}
	</span>
);

/** A question's result as its mark alone, what it says in the tooltip; nothing where the question was not asked. */
export function ResultMark({ verdict }: { verdict?: OverviewVerdict }) {
	if (!verdict) return null;
	const { mark, tone } = resultOf(verdict);
	return (
		<span className={`xp-result ${tone}`} title={toldOf(verdict)}>
			{/* replays counted have no mark of their own */}
			{mark || "~"}
		</span>
	);
}
