// What each side's samples were sent with, from the variants' kept requests, and what an answer cost: a comparison's
// grades are read against these, for the message diff shows none of them.
import { createHash } from "node:crypto";
import type { Side, SideSent } from "@graph-bench/contracts";
import type { ExperimentContext } from "../experiment";
import type { PairRecord, SentSettings } from "../records";

const distinct = (values: (string | undefined)[]): string[] =>
	[...new Set(values.filter((value) => value !== undefined))] as string[];

/** `output_config.effort`; with none, what `thinking` sets; with neither, the API's default. */
function effortOf({ effort, thinking }: SentSettings): string {
	if (effort) return effort;
	if (!thinking) return "default";
	const set = JSON.parse(thinking) as { type?: string; budget_tokens?: number };
	if (set.type === "enabled")
		return `thinking ${set.budget_tokens?.toLocaleString("en-US") ?? "on"}`;
	return set.type === "disabled" ? "no thinking" : (set.type ?? "default");
}

const schemaOf = ({ format }: SentSettings): string =>
	format
		? `json schema ${createHash("sha256").update(format).digest("hex").slice(0, 4)}`
		: "none";

const meanOf = (values: number[]): number | undefined =>
	values.length
		? values.reduce((sum, each) => sum + each, 0) / values.length
		: undefined;

export function sentOf(
	context: ExperimentContext,
	pairs: PairRecord[],
): Record<Side, SideSent> {
	const sideOf = (side: Side): SideSent => {
		// a sample once, though several pairs read it
		const samples = [
			...new Map(
				pairs.map((pair) => [
					`${pair[side].variant}/${pair[side].n}`,
					pair[side],
				]),
			).values(),
		];
		const settings = new Map(
			distinct(samples.map((each) => each.variant)).map((variant) => [
				variant,
				context.records.variants.settingsOf(variant),
			]),
		);
		const kept = samples.flatMap((each) => {
			const held = settings.get(each.variant);
			return held ? [held] : [];
		});
		const answers = samples.flatMap((each) => {
			const tried = context.records.tries
				.ofVariant(each.variant)
				.find((one) => one.kind === "try" && one.n === each.n);
			return tried ? [tried] : [];
		});
		const outputs = answers.flatMap((each) => {
			const tokens = (each.usage as { output_tokens?: number } | undefined)
				?.output_tokens;
			return typeof tokens === "number" ? [tokens] : [];
		});
		const cost = meanOf(
			answers.flatMap((each) => (each.cost === undefined ? [] : [each.cost])),
		);
		const outputTokens = meanOf(outputs);
		return {
			model: distinct(kept.map((each) => each.model)),
			effort: distinct(kept.map(effortOf)),
			maxTokens: distinct(
				kept.map(
					(each) => each.maxTokens?.toLocaleString("en-US") ?? "not set",
				),
			),
			temperature: distinct(
				kept.map((each) => each.temperature?.toString() ?? "default"),
			),
			schema: distinct(kept.map(schemaOf)),
			unrecorded: samples.length - kept.length,
			...(cost !== undefined ? { cost } : {}),
			...(outputTokens !== undefined ? { outputTokens } : {}),
		};
	};
	return { a: sideOf("a"), b: sideOf("b") };
}
