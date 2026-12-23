// A version's result in one line, read without pointing at anything (prototype verdict-readable, `VerdictLine`): what its
// first question to improve says, on how many cases, how sure, and what became of the questions that must not get worse.
// Its two lines are there, empty, before any judge has said something: nothing moves when it is said. In the list of
// versions, brief: no interval, a question by its own short name as the pane names it (T65), the guards counted (their names are
// the list's columns), so that a line is cut, if at all, after the name (T46, V2-20); whole on its tooltip.
import {
	identicalOutputsWordsOf,
	insideSpreadWordsOf,
	type OverviewVerdict,
	SAME_BAND,
	spreadResultWordsOf,
	spreadWordsOf,
} from "@graph-bench/contracts";
import { identifierOf } from "./criterion-name";
import { intervalWordsOf, resultOf, tooFewWordsOf } from "./verdict-figures";

/** `5 of 6 cases better`, the way most of them went, in what the verdict counts: conversations, cases where each is one
 * (T123, as the CLI's); none where the counts are not there. */
function countWordsOf({
	n,
	cases,
	moved,
}: OverviewVerdict): string | undefined {
	if (n === undefined || !moved) return undefined;
	const unit = cases === undefined || cases === n ? "cases" : "conversations";
	return moved.down > moved.up
		? `${moved.down} of ${n} ${unit} worse`
		: `${moved.up} of ${n} ${unit} better`;
}

/** How sure the result is: settled one way, or not yet, in the CLI's one word for it (W-8). */
const SURE: Record<string, string> = {
	better: "sure",
	worse: "sure",
};
const UNSURE = "can't tell";

const isJudged = (verdict: OverviewVerdict) =>
	resultOf(verdict).word !== "judging";

/** What the first question to improve says; whole, with the cases the version gave the original's outputs on, as show
 * says them (C3-2-13), and the original's spread against itself after it, as show says it on every judged line (D3-1). */
export function aimWordsOf(
	verdict: OverviewVerdict,
	isBrief = false,
): string | undefined {
	const moved = movedWordsOf(verdict, isBrief);
	if (isBrief || !isJudged(verdict)) return moved?.words;
	const { identicalCases } = verdict;
	const sameOutputs = identicalCases && identicalOutputsWordsOf(identicalCases);
	const said =
		sameOutputs && verdict.standing === "tied"
			? [`same on ${identifierOf(verdict.reading)}: ${sameOutputs}`]
			: [moved?.words, sameOutputs];
	const spread = !moved?.isSpreadSaid && spreadWordsOf(verdict);
	return [...said, spread].filter(Boolean).join(" · ") || undefined;
}

/** How the first question to improve moved, and whether its words already name the original's spread; nothing before it
 * is judged; brief, without its interval or spread. */
function movedWordsOf(
	verdict: OverviewVerdict,
	isBrief = false,
): { words: string; isSpreadSaid?: boolean } | undefined {
	if (!isJudged(verdict)) return undefined;
	const { word } = resultOf(verdict);
	const on = `on ${identifierOf(verdict.reading)}`;
	// V5-4: too few cases can't tell, why in show's words
	const tooFew = tooFewWordsOf(verdict);
	if (tooFew) return { words: `${word} ${on}: ${tooFew}` };
	if (verdict.standing === "tied")
		return { words: `same ${on}: the outputs were identical` };
	const interval = !isBrief && intervalWordsOf(verdict);
	if (word === "same")
		return {
			words: `same ${on}: within ±${SAME_BAND} of no change${interval ? ` (${interval})` : ""}`,
		};
	const sure = `${countWordsOf(verdict) ?? word} ${on}, ${SURE[word] ?? UNSURE}`;
	// T51: inside the original's own spread nothing is settled yet: its figure said inside that spread, plainly (W-9)
	const inside =
		verdict.withinSpread && !isBrief && insideSpreadWordsOf(verdict);
	if (inside) return { words: `${sure}: ${inside}`, isSpreadSaid: true };
	return { words: `${sure}${interval ? ` (${interval})` : ""}` };
}

/** V5-4: why each open one on too few cases can't tell, as show says it: `facts: can't tell, 0 of 6 cases up, 0 down; a
 * result needs 7`. */
const tooFewGuardsOf = (open: readonly OverviewVerdict[]): string[] =>
	open.flatMap((each) => {
		const tooFew = tooFewWordsOf(each);
		return tooFew
			? [`${identifierOf(each.reading)}: ${resultOf(each).word}, ${tooFew}`]
			: [];
	});

/** D4-3: each guard's spread against the original, as show says it: `keeps-the-facts: the original against itself −43 to
 * +43, 0 inside it`. */
const guardSpreadsOf = (judged: readonly OverviewVerdict[]): string[] =>
	judged.flatMap((each) => {
		const spread = spreadResultWordsOf(each);
		return spread ? [`${identifierOf(each.reading)}: ${spread}`] : [];
	});

/** What became of the questions that must not get worse, counted in the words the grid and show say them (V5-4):
 * `facts got worse`, `2 no loss seen, 1 can't tell`; whole with why those on too few cases can't. */
function guardWordsOf(
	guards: readonly OverviewVerdict[],
	isBrief = false,
): { words: string; isWorse: boolean } | undefined {
	const judged = guards.filter(isJudged);
	if (!judged.length) return undefined;
	const worse = judged.filter((each) => resultOf(each).tone === "err");
	if (worse.length)
		return {
			words: isBrief
				? `must not get worse: ${worse.length} got worse`
				: `${worse.map((each) => identifierOf(each.reading)).join(", ")} got worse`,
			isWorse: true,
		};
	const counted = new Map<string, number>();
	for (const each of judged) {
		const { word } = resultOf(each);
		counted.set(word, (counted.get(word) ?? 0) + 1);
	}
	const why = isBrief ? [] : tooFewGuardsOf(judged);
	const spreads = isBrief ? [] : guardSpreadsOf(judged);
	return {
		words: `must not get worse: ${[...counted].map(([word, n]) => `${n} ${word}`).join(", ")}${why.length ? ` (${why.join("; ")})` : ""}${spreads.map((each) => ` · ${each}`).join("")}`,
		isWorse: false,
	};
}

export function VerdictLine(props: {
	verdicts: readonly OverviewVerdict[];
	/** In the list of versions. */
	isBrief?: boolean;
}) {
	const guards = props.verdicts.filter((each) => each.guardrail);
	const aim = props.verdicts.find((each) => !each.guardrail);
	const aimWords = aim && aimWordsOf(aim, props.isBrief);
	const guard = guardWordsOf(guards, props.isBrief);
	const whole = aim && aimWordsOf(aim);
	const tone = aim ? resultOf(aim).tone : "plain";
	const mark = aim && aimWords ? `${resultOf(aim).mark} ` : "";
	return (
		<span
			className="xp-verdict-line"
			title={
				[whole, guardWordsOf(guards)?.words].filter(Boolean).join("\n") ||
				undefined
			}
			data-component="VerdictLine"
		>
			<span>
				<span className={`xp-${tone === "plain" ? "faint" : tone}`}>
					{mark}
				</span>
				{aimWords}
			</span>
			{aimWords && guard && <span className="xp-verdict-dot"> · </span>}
			{guard && (
				<span className={guard.isWorse ? "xp-err" : undefined}>
					{guard.words}
				</span>
			)}
		</span>
	);
}
