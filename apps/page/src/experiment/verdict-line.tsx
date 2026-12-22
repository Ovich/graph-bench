// A version's result in one line, read without pointing at anything (prototype verdict-readable, `VerdictLine`): what its
// first question to improve says, on how many cases, how sure, and what became of the questions that must not get worse.
// Its line is there, empty, before any judge has said something: nothing moves when it is said.
import type { OverviewVerdict } from "@graph-bench/contracts";
import { identifierOf } from "./criterion-name";
import { intervalWordsOf, resultOf, spreadWordsOf } from "./verdict-figures";

/** `5 of 6 cases better`, the way most of them went; none where the counts are not there. */
function countWordsOf({ n, moved }: OverviewVerdict): string | undefined {
	if (n === undefined || !moved) return undefined;
	return moved.down > moved.up
		? `${moved.down} of ${n} cases worse`
		: `${moved.up} of ${n} cases better`;
}

/** How sure the result is: settled one way, or not yet. */
const SURE: Record<string, string> = {
	better: "sure",
	worse: "sure",
};

const isJudged = (verdict: OverviewVerdict) =>
	resultOf(verdict).word !== "judging";

/** The words a question that must not get worse reads as having held. */
const HELD = new Set(["no loss", "same", "better"]);

/** What the first question to improve says; nothing before it is judged. */
function aimWordsOf(verdict: OverviewVerdict): string | undefined {
	if (!isJudged(verdict)) return undefined;
	const { word } = resultOf(verdict);
	const on = `on ${identifierOf(verdict.reading)}`;
	if (word === "too few") return `too few cases for a result ${on}`;
	if (verdict.withinSpread)
		return `same ${on}: within the original's own spread (${spreadWordsOf(verdict)})`;
	if (word === "same") return `same ${on}: the outputs were identical`;
	const interval = intervalWordsOf(verdict);
	return [
		countWordsOf(verdict) ?? word,
		`${on}, ${SURE[word] ?? "not yet sure"}${interval ? ` (${interval})` : ""}`,
	].join(" ");
}

/** What became of the questions that must not get worse: `all 3 held`, `facts got worse`, `2 held, 1 not yet sure`. */
function guardWordsOf(
	guards: readonly OverviewVerdict[],
): { words: string; isWorse: boolean } | undefined {
	const judged = guards.filter(isJudged);
	if (!judged.length) return undefined;
	const worse = judged.filter((each) => resultOf(each).tone === "err");
	if (worse.length)
		return {
			words: `${worse.map((each) => identifierOf(each.reading)).join(", ")} got worse`,
			isWorse: true,
		};
	const held = judged.filter((each) => HELD.has(resultOf(each).word)).length;
	const open = judged.length - held;
	return {
		words: `must not get worse: ${open ? `${held} held, ${open} not yet sure` : `all ${held} held`}`,
		isWorse: false,
	};
}

export function VerdictLine(props: {
	verdicts: readonly OverviewVerdict[];
	className?: string;
}) {
	const guards = props.verdicts.filter((each) => each.guardrail);
	const aim = props.verdicts.find((each) => !each.guardrail);
	const aimWords = aim && aimWordsOf(aim);
	const guard = guardWordsOf(guards);
	const tone = aim ? resultOf(aim).tone : "plain";
	const mark = aim && aimWords ? `${resultOf(aim).mark} ` : "";
	return (
		<span
			className={`xp-verdict-line${props.className ? ` ${props.className}` : ""}`}
			title={[aimWords, guard?.words].filter(Boolean).join("\n") || undefined}
			data-component="VerdictLine"
		>
			<span className="xp-verdict-aim">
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
