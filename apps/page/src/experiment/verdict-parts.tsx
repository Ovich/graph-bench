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

/** Something under way. */
export const LiveDot = (props: { title?: string }) => (
	<span className="xp-dot" title={props.title} />
);

/** A question's result as its mark alone, what it says in the tooltip; nothing where the question was not asked. */
export function ResultMark(props: { verdict?: OverviewVerdict }) {
	if (!props.verdict) return null;
	const { mark, tone } = resultOf(props.verdict);
	return (
		<span className={`xp-result ${tone}`} title={toldOf(props.verdict)}>
			{mark}
		</span>
	);
}
