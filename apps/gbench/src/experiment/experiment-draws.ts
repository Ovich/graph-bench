// A version's answers drawn again (the compare spec §3, "Fresh answers"): the line that does it and its price. A version
// kept because its answers won carries their luck into every later comparison, until it has others.
import type { VersionKey } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import type { ExperimentRecord } from "../records";
import { keptOnAll } from "./experiment-reference";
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
	// a tag sends what its labs hold now; another version of theirs, by its name
	const tags = (labs.get(requests[0]?.lab ?? "")?.tags ?? []).flatMap(
		(each) => {
			const held = new Set(labs.tagged(each).map((lab) => lab.name));
			return requests.every(({ lab }) => held.has(lab))
				? [{ each, isWhole: held.size === requests.length }]
				: [];
		},
	);
	const tag = tags.find(({ isWhole }) => isWhole) ?? tags[0];
	const isCurrent =
		tag?.isWhole &&
		requests.every(
			({ lab, name }) => variants.ofLab(lab).at(-1)?.name === name,
		);
	return {
		line: gbenchLine(
			"resend",
			...(tag ? ["--tag", tag.each] : [`v:${requests[0]?.name}`]),
			...(tag && !isCurrent ? ["--version", version.address] : []),
			"--n",
			`${TRIES}`,
		),
		dollars: mean * TRIES * requests.length,
	};
}

/** A verdict takes as many answers a case, on most cases. */
export const ANSWERS_LEAST = 2;

/** The answers that are new to no comparison of these two: what one of theirs read, and what any keep stood on. */
export const spentBy = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	a: VersionKey,
	b: VersionKey,
): ReadonlySet<string> => {
	const { comparisons } = context.records;
	const ofBoth = comparisons
		.of(experiment.id)
		.filter((each) => [a, b].every((key) => key === each.a || key === each.b));
	return new Set(
		[...ofBoth.map(({ id }) => id), ...keptOnAll(context, experiment)]
			.flatMap((id) => comparisons.pairsOf(id))
			.flatMap((pair) => [pair.a, pair.b])
			.map((side) => `v:${side.variant}/t:${side.n}`),
	);
};

/** The draws of the versions that lack answers for a verdict, what is spent left out. */
export const drawsOf = (
	context: ExperimentContext,
	versions: readonly HeldVersion[],
	spent: ReadonlySet<string> = new Set(),
): ReturnType<typeof drawOf>[] =>
	versions
		.filter(({ cases }) => {
			const lacking = [...cases.values()].filter(
				({ name }) =>
					context.records.tries
						.ofVariant(name)
						.filter(
							(each) =>
								each.kind === "try" &&
								each.status === "answered" &&
								!spent.has(`v:${name}/t:${each.n}`),
						).length < ANSWERS_LEAST,
			);
			return lacking.length * 2 >= cases.size;
		})
		.map((version) => drawOf(context, version));

/** What follows a keep that holds: new answers of either that lacks them, then both compared on those. */
export function afterKeep(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	kept: HeldVersion,
): { text: string; next: string[] } {
	const original = versionsOf(context, experiment).get(ORIGINAL);
	const draws = drawsOf(
		context,
		[kept, ...(original ? [original] : [])],
		spentBy(context, experiment, kept.key, ORIGINAL),
	);
	const dollars = draws.reduce((sum, each) => sum + each.dollars, 0);
	return {
		text: `it is the one to beat now, not confirmed on new answers yet: ${draws.length ? `draw again, about ${moneyText(dollars)}, then ` : ""}compare it with the original, on answers that chose nothing`,
		next: [
			...draws.map(({ line }) => line),
			gbenchLine("compare", kept.address, ORIGINAL, "--fresh"),
		],
	};
}
