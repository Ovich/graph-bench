// The rubric's scripts on a comparison's pairs: run once as the pairs are drawn, each answer kept with its pair, each
// script's hash and the reply it read kept with the comparison, so a verdict names the exact checks it held to.
import type { CaseFacts, MandateCheck, Side } from "@graph-bench/contracts";
import type { CheckMark, PairRecord, RanScript } from "../records";
import { runScript, scriptError, scriptHash } from "../lib/check-scripts";

/** The rubric's checks the bench runs itself. */
export const scriptsOf = (
	checks: readonly MandateCheck[] | undefined,
): (MandateCheck & { script: string })[] =>
	(checks ?? []).filter(
		(check): check is MandateCheck & { script: string } =>
			check.by === "script" && check.script !== undefined,
	);

/** A case's sources as one text: its `--sources` file, then what both sides were sent. */
export const sourcesText = (facts: CaseFacts | undefined): string =>
	[facts?.source ?? "", ...(facts?.messages ?? []).map((each) => each.text)]
		.filter(Boolean)
		.join("\n\n");

/** What is wrong with the rubric's scripts in this project, or nothing. */
export const scriptsError = (
	recordsFolder: string,
	checks: readonly MandateCheck[] | undefined,
): string | undefined =>
	scriptsOf(checks)
		.map((check) => scriptError(recordsFolder, check.script))
		.find(Boolean);

type Drawn = Pick<PairRecord, "case" | "a" | "b">;

/** Every script on both sides of every pair. */
export function checkedPairs<Pair extends Drawn>(
	recordsFolder: string,
	checks: readonly MandateCheck[] | undefined,
	pairs: readonly Pair[],
	facts: Record<string, CaseFacts>,
	reads: RanScript["reads"],
	self: string[],
): { pairs: (Pair & Pick<PairRecord, "checks">)[]; ran: RanScript[]; failed: string[] } {
	const scripts = scriptsOf(checks);
	if (!scripts.length) return { pairs: [...pairs], ran: [], failed: [] };
	const sides: Side[] = ["a", "b"];
	const inputs = pairs.flatMap((pair) =>
		sides.map((side) => ({
			reply: pair[side].text,
			sources: sourcesText(facts[pair.case]),
			case: pair.case,
		})),
	);
	const failed: string[] = [];
	const byScript = scripts.map((check) => {
		const ran = runScript(recordsFolder, check.script, inputs, self);
		if (ran.failed) failed.push(ran.failed);
		return ran.marks;
	});
	const marked = pairs.map((pair, at) => ({
		...pair,
		checks: Object.fromEntries(
			sides.map((side, place) => [
				side,
				Object.fromEntries(
					scripts.map((check, which) => [
						check.name,
						byScript[which]?.[at * 2 + place] ?? null,
					]),
				),
			]),
		) as Record<Side, Record<string, CheckMark | null>>,
	}));
	return {
		pairs: marked,
		ran: scripts.map((check) => ({
			name: check.name,
			script: check.script,
			hash: scriptHash(recordsFolder, check.script),
			reads,
			...(check.gate ? { gate: true as const } : {}),
		})),
		failed,
	};
}
