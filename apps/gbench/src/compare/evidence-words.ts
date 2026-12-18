// A comparison's evidence in words, the same in `compare` and `show compare:<n>` (criterion-verdicts#D1): a row per
// criterion, and why it is read with care.
import { type CriterionEvidence, sharePercent } from "@graph-bench/contracts";
import { plural } from "../lib/plural";

/** Why the evidence is read with care. */
export const CAVEAT_WORDS = {
	"pairs without a pick": "too many pairs have no pick",
	"failed sends": "too many samples failed on one side",
	"samples left out": "too many samples of one side were left out",
} as const;

/** Each criterion's evidence, a row: its win rate on cases, its counts, its guardrail and trust. */
export const evidenceRows = (
	evidence: readonly CriterionEvidence[],
): string[] => {
	const width = Math.max(
		0,
		...evidence.map(({ criterion }) => criterion.length),
	);
	return evidence.map(
		(each) =>
			`  ${each.criterion.padEnd(width)}  ${each.cases ? `${sharePercent(each.winRate)} % (95 % CI ${sharePercent(each.ci95[0])}–${sharePercent(each.ci95[1])})` : "not read"}  ${each.wins} W · ${each.ties} T · ${each.losses} L on ${plural(each.cases, "case")} · ${each.grader}${each.guardrail ? ` · guardrail ${each.guardrail}` : ""}${each.trust === "not calibrated" ? "" : ` · ${each.trust}`}`,
	);
};

/** A self-check's single graders graded twice: per criterion, how alike; and the verdict, said once. */
export const retestLines = (comparison: {
	retest?: {
		criterion: string;
		of: number;
		exact: number;
		withinOne: number;
		widest: number;
	}[];
	verdict?: { state: string; why?: string };
}): string[] => [
	...(comparison.retest ?? []).map((each) =>
		each.of
			? `${each.criterion} graded again by fresh judges: ${each.exact} of ${each.of} the same, ${each.withinOne} within one, widest gap ${each.widest}; the writer's own spread between replies is not the judge's`
			: `${each.criterion} graded again by fresh judges: none in yet`,
	),
	...(comparison.verdict
		? [
				`self-check ${comparison.verdict.state === "unmeasured" ? "not measured" : comparison.verdict.state}${comparison.verdict.why && comparison.verdict.state !== "unmeasured" ? `: ${comparison.verdict.why}` : comparison.verdict.why ? `: ${comparison.verdict.why.replace(/^not measured: /, "")}` : ""}`,
			]
		: []),
];
