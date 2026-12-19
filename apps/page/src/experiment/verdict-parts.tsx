// The small parts a verdict is drawn with (prototype `tag`, `gchip`, `cd`): a state as a pill, a grader as a chip, a
// figure with its 95 % interval as a bar around its even point. Shared by the comparison detail and the overview.
import {
	type CaseInterval,
	type CriterionGrader,
	type CriterionVerdict,
	valueReachOf,
} from "@graph-bench/contracts";
import type { ReactNode } from "react";
import { digitsOf } from "./answer-words";

export type TagTone = "ok" | "err" | "wait" | "acc" | "plain";

export function Tag(props: {
	tone?: TagTone;
	title?: string;
	children: ReactNode;
}) {
	return (
		<span
			className={`xd-tag tone-${props.tone ?? "plain"}`}
			title={props.title}
		>
			{props.children}
		</span>
	);
}

/** Marks a comparison that confirms a keep, by what it was drawn on. */
export const SetTag = (props: { set: "test" | "fresh" | undefined }) =>
	props.set && (
		<Tag tone="acc">{props.set === "test" ? "test set" : "fresh samples"}</Tag>
	);

const GRADER_WORDS: Record<CriterionGrader, string> = {
	pairwise: "LLM · pairwise",
	single: "LLM · single",
	"yes or no": "LLM · yes or no",
	programmatic: "deterministic",
};

const GRADER_LETTER: Record<CriterionGrader, string> = {
	pairwise: "P",
	single: "S",
	"yes or no": "Y",
	programmatic: "D",
};

/** The grader as one letter, as the overview marks it; its full name in the tooltip. */
export const GraderChip = (props: { grader: CriterionGrader }) => (
	<span
		className={`xd-gchip ${props.grader.replaceAll(" ", "-")}`}
		title={GRADER_WORDS[props.grader]}
	>
		{GRADER_LETTER[props.grader]}
	</span>
);

/** The same letter, beside a criterion's name in the overview. */
export const GraderMark = (props: { grader: CriterionGrader }) => (
	<span className="xo-mk" title={GRADER_WORDS[props.grader]}>
		{GRADER_LETTER[props.grader]}
	</span>
);

/** A result in one word and its colour: grey while it isn't settled, or was settled by older rules alone. */
export function resultOf({
	standing,
	guardrail,
	olderRules,
}: Pick<CriterionVerdict, "standing" | "guardrail" | "olderRules">): {
	word: string;
	tone: TagTone;
} {
	if (standing === "not judged yet") return { word: "judging", tone: "plain" };
	if (standing === "tied") return { word: "same", tone: "plain" };
	const isWorse = standing === "worse" || guardrail === "breached";
	if (!isWorse && standing !== "better")
		return { word: "can't tell", tone: "plain" };
	const word = isWorse ? "worse" : "better";
	return { word, tone: olderRules ? "plain" : isWorse ? "err" : "ok" };
}

/** The scale a verdict's figure is drawn on: a win rate 0 to 1 even at ½; a difference around 0. */
function scaleOf(verdict: CriterionVerdict):
	| {
			interval: CaseInterval;
			low: number;
			high: number;
			even: number;
	  }
	| undefined {
	if (verdict.winRate)
		return { interval: verdict.winRate, low: 0, high: 1, even: 0.5 };
	if (!verdict.difference) return undefined;
	const reach = valueReachOf(verdict.grader);
	return { interval: verdict.difference, low: -reach, high: reach, even: 0 };
}

const shareOn = (value: number, low: number, high: number) =>
	Math.max(0, Math.min(100, ((value - low) / (high - low)) * 100));

/** The figure's interval as a band, the figure as a tick, the even point as a line. */
export function IntervalBar(props: { verdict: CriterionVerdict }) {
	const scale = scaleOf(props.verdict);
	// `unscaled`, never `empty`: the shell's `.empty` is a whole screen's empty state, 200 px tall (GP1 GUI-8)
	if (!scale) return <span className="xd-cd unscaled" />;
	const { interval, low, high, even } = scale;
	const from = shareOn(interval.low, low, high);
	const to = shareOn(interval.high, low, high);
	return (
		<span
			// `tone-`: a bare `wait` is the graph tool's, boxed and padded
			className={`xd-cd tone-${resultOf(props.verdict).tone}`}
			aria-hidden="true"
		>
			<span className="z" style={{ left: `${shareOn(even, low, high)}%` }} />
			<i style={{ left: `${from}%`, width: `${Math.max(to - from, 1)}%` }} />
			<b style={{ left: `${shareOn(interval.value, low, high)}%` }} />
		</span>
	);
}

const percent = (share: number) => `${Math.round(share * 100)} %`;
/** A number with a real minus sign (GP1, GUI-7): `−0.78`, never `-0.78`. */
const withMinus = (text: string) => text.replace(/^-/, "−");
const signed = (value: number, digits: number) =>
	`${value > 0 ? "+" : ""}${withMinus(value.toFixed(digits))}`;
const bound = (value: number, digits: number) =>
	Number.isFinite(value) ? withMinus(value.toFixed(digits)) : "?";

/** `72 % [54–88]` for a win rate, `+1.20 [0.40–2.00]` for a difference. */
export function figureWords(verdict: CriterionVerdict):
	| {
			figure: string;
			range: string;
	  }
	| undefined {
	if (verdict.identical !== undefined)
		return { figure: "tied", range: `${verdict.identical} pairs identical` };
	if (verdict.winRate) {
		const { value, low, high } = verdict.winRate;
		return {
			figure: percent(value),
			range: `${Math.round(low * 100)}–${Math.round(high * 100)}`,
		};
	}
	if (!verdict.difference) return undefined;
	const { value, low, high } = verdict.difference;
	const digits = digitsOf(verdict.grader);
	return {
		figure: signed(value, digits),
		range: `${bound(low, digits)} to ${bound(high, digits)}`,
	};
}
