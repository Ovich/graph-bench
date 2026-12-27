// What the cases' marks mean, each said in its own mark's tip and nowhere else (no legend lines, as the approved
// sequential-testing prototype has it): Δ, how much better the version is than the one it is read against in that case;
// ±, a case whose replays answered very differently; the dashed outline, an answer its judges disagree on (T146).
import type { CriterionGrader } from "@graph-bench/contracts";
import { Explained } from "../lib/explained";
import { identifierOf } from "./criterion-name";

/** Δ's tip: `Δ how much better v5 is than original on holds_more_value, in that case: −100 to +100, above 0 better`; the original's, between
 * two of its replays. */
export const deltaTipOf = (
	a: string,
	b: string,
	on: string,
	grader?: CriterionGrader,
) => {
	const span = grader === "single" ? "in grades, −4 to +4" : "−100 to +100";
	return a === b
		? `Δ how far two replays of ${a} stand apart on ${identifierOf(on)}, in that case: ${span}`
		: `Δ how much better ${b} is than ${a} on ${identifierOf(on)}, in that case: ${span}, above 0 better`;
};

/** ±'s tip. */
export const UNSTABLE_TIP =
	"± unstable: its replays came out very differently, so one alone is not reliable";

/** The dashed outline's tip: an answer its judges disagree on. */
export const DISAGREED_TIP =
	"judges disagree: asked twice, the two sides turned round, they answered differently, so it is not reliable";

/** What `picked` says beside a case. */
export const PICKED_TIP =
	"Chosen by name when a version was tried, not by the bench. It counts like any other case.";

/** What `confirmation` says, wherever it stands. */
export const CONFIRMATION_TIP =
	"A last check, on demand: the version replayed on cases of the list no version has run on, to see whether its result holds there too.";

/** A pair's answer in the judges' words: what stands behind it in its `title`; where its judges disagree, the
 * dashed outline, and a tip saying what it answered and what the outline means. */
export function JudgesAnswer(props: {
	words: string;
	title: string;
	isSplit: boolean;
	/** Its row opens the judges' reasons: the tip is told with that row's focus. */
	reasons: readonly unknown[];
	tone: string;
}) {
	if (!props.isSplit)
		return (
			<code className={props.tone} title={props.title}>
				{props.words}
			</code>
		);
	return (
		<Explained
			isInControl={props.reasons.length > 0}
			isToldFirst
			says={
				<span className="tip-lines">{`${props.title}\n${DISAGREED_TIP}`}</span>
			}
		>
			<code className={`${props.tone} xp-split`}>{props.words}</code>
		</Explained>
	);
}
