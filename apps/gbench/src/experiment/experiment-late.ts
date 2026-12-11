// Late peer verdicts and the end's roster (exp-reading-2#1250): a peer's verdict on a round of an ended experiment is
// filed and marked late; `--end` names the peers not filed on the last try round. Nothing waits, nothing is judged.
import { gbenchLine } from "../lib/command-lines";
import type { ExperimentRecord, VerdictRecord } from "../records";
import { peersFiledOf } from "./experiment-peers";
import { type ExperimentContext, roundsOf } from "./experiment-rounds";

/** The experiment a variant's rounds ran under, the newest; ended ones included. */
export function experimentOfVariant(
	context: ExperimentContext,
	variant: string,
): ExperimentRecord | undefined {
	const id = context.records.tries
		.ofVariant(variant)
		.findLast((each) => each.experiment !== undefined)?.experiment;
	return id === undefined ? undefined : context.records.experiments.get(id);
}

/** `ended` of the experiment a verdict was filed under. */
export const endedOf = (
	context: ExperimentContext,
	verdict: VerdictRecord,
): string | undefined =>
	context.records.experiments.get(verdict.experiment)?.ended ?? undefined;

/** "  late" when the verdict was filed after its experiment ended (ISO strings compare in time order). */
export function lateMark(
	context: ExperimentContext,
	verdict: VerdictRecord,
): string {
	const ended = endedOf(context, verdict);
	return ended && verdict.at > ended ? "  late" : "";
}

/** For `--end`: the peers not filed on the last try round, each with its next line; nothing when none or all filed. */
export function endRosterLines(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): { lines: string[]; next: string[] } {
	const last = roundsOf(context, experiment.id)
		.filter((round) => round.kind === "try")
		.at(-1);
	const names = experiment.mandate.peers.map((peer) => peer.name);
	if (!last || names.length === 0) return { lines: [], next: [] };
	const missing = peersFiledOf(
		names,
		context.records.verdicts
			.ofVariant(last.variant)
			.filter((each) => each.experiment === experiment.id),
	)
		.filter((peer) => !peer.filed)
		.map((peer) => peer.name);
	if (missing.length === 0) return { lines: [], next: [] };
	return {
		lines: [`peers not filed on round ${last.round}: ${missing.join(", ")}`],
		next: missing.map((peer) =>
			gbenchLine("show", `v:${last.variant}`, "--brief", "--by", peer),
		),
	};
}
