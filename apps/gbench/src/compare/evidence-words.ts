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
