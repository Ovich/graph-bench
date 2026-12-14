// A version's answers drawn again (the compare spec §3, "Fresh answers"): the line that does it and its price. A version
// kept because its answers won carries their luck into every later comparison, until it has others.
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import type { ExperimentRecord } from "../records";
import type { ExperimentContext } from "./experiment-rounds";
import { type HeldVersion, ORIGINAL, versionsOf } from "./experiment-versions";

/** Answers a case, as a comparison takes by default. */
const TRIES = 3;

export function drawOf(
	context: ExperimentContext,
	version: HeldVersion,
): { line: string; dollars: number } {
	const { tries, labs, variants } = context.records;
	const requests = [...version.cases.values()];
	const costs = requests.flatMap(({ name }) =>
		tries
			.ofVariant(name)
			.flatMap((each) => (each.kind === "try" ? (each.cost ?? []) : [])),
	);
	const mean = costs.reduce((sum, cost) => sum + cost, 0) / (costs.length || 1);
	// a tag sends what its labs hold now: only when that is this version, whole
	const isCurrent = requests.every(
		({ lab, name }) => variants.ofLab(lab).at(-1)?.name === name,
	);
	const tag =
		isCurrent &&
		labs.get(requests[0]?.lab ?? "")?.tags.find((each) => {
			const held = new Set(labs.tagged(each).map((lab) => lab.name));
			return (
				held.size === requests.length &&
				requests.every(({ lab }) => held.has(lab))
			);
		});
	return {
		line: gbenchLine(
			"resend",
			...(tag ? ["--tag", tag] : [`v:${requests[0]?.name}`]),
			"--n",
			`${TRIES}`,
		),
		dollars: mean * TRIES * requests.length,
	};
}

/** What follows a confirmed keep: its own answers again, the original's too when they all chose it, then how far it has come. */
export function afterKeep(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	kept: HeldVersion,
	comparison: number | undefined,
): { text: string; next: string[] } {
	const { comparisons, tries } = context.records;
	const original = versionsOf(context, experiment).get(ORIGINAL);
	const pairs = comparison === undefined ? [] : comparisons.pairsOf(comparison);
	const chose = new Set(
		pairs.flatMap(({ a, b }) =>
			[a, b].map((each) => `${each.variant}/${each.n}`),
		),
	);
	const isSpent =
		original &&
		[...original.cases.values()].every(({ name }) =>
			tries
				.ofVariant(name)
				.every(
					(each) =>
						each.status !== "answered" || chose.has(`${name}/${each.n}`),
				),
		);
	const draws = [kept, ...(isSpent ? [original] : [])].map((version) =>
		drawOf(context, version),
	);
	const dollars = draws.reduce((sum, each) => sum + each.dollars, 0);
	return {
		text: `the next versions are compared with it: draw its answers again, about ${moneyText(dollars)}, since these won by their luck too; then measure how far it is from the original`,
		next: [
			...draws.map(({ line }) => line),
			...(original
				? [
						gbenchLine(
							"compare",
							`v:${[...kept.cases.values()].at(-1)?.name}`,
							ORIGINAL,
							"--fresh",
						),
					]
				: []),
		],
	};
}
