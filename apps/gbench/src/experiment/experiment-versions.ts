// An experiment's versions (the compare spec §1): one `--why` on all its cases, and the original. An idea of before is read
// from the rounds it was sent in; a version from its requests, so its answers count whenever they were sent.
import { ideaKeyOf, type VersionKey } from "@graph-bench/contracts";
import type { ExperimentRecord, VariantRecord } from "../records";
import {
	type ExperimentContext,
	ideaFactsOf,
	roundsOf,
} from "./experiment-rounds";

export const ORIGINAL: VersionKey = "original";

export interface HeldVersion {
	key: VersionKey;
	/** Its words, or `the original`; with neither, its newest variant's address. */
	name: string;
	/** Its newest request, by case. */
	cases: ReadonlyMap<string, VariantRecord>;
	/** Every request it was sent as, oldest first. */
	variants: readonly VariantRecord[];
}

/** By key, in the order their first request was made. */
export const versionsOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): ReadonlyMap<VersionKey, HeldVersion> =>
	context.records.kept(`versions ${experiment.id}`, () =>
		readVersionsOf(context, experiment),
	);

function readVersionsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): ReadonlyMap<VersionKey, HeldVersion> {
	const { labs, variants } = context.records;
	const rounds = roundsOf(context, experiment.id);
	const sent = new Set(rounds.map((round) => round.variant));
	const found: { key: VersionKey; of: string; variant: VariantRecord }[] = [];
	for (const name of new Set(rounds.map((round) => round.lab))) {
		const requests = variants.ofLab(name).flatMap((variant) => {
			const facts = ideaFactsOf(context, variant.name);
			// the original's free answers may be older than the experiment
			return sent.has(variant.name) || facts.baseline
				? [{ variant, facts }]
				: [];
		});
		const of = labs.get(name)?.source.case ?? name;
		for (const { variant, facts } of requests) {
			const { baseline, ...words } = facts;
			const isAlone =
				facts.why !== undefined &&
				requests.filter((each) => each.facts.why === facts.why).length === 1;
			const key = baseline && !isAlone ? ORIGINAL : ideaKeyOf(words);
			found.push({ key, of, variant });
		}
	}
	found.sort((x, y) => (x.variant.created < y.variant.created ? -1 : 1));
	return new Map(
		[...Map.groupBy(found, (each) => each.key)].map(([key, held]) => [
			key,
			{
				key,
				name:
					key === ORIGINAL
						? "the original"
						: key.startsWith("why:")
							? key.slice("why:".length)
							: `v:${held.at(-1)?.variant.name}`,
				cases: new Map(held.map((each) => [each.of, each.variant])),
				variants: held.map((each) => each.variant),
			},
		]),
	);
}

/** The version a variant is a request of; undefined when it is none of the experiment's. */
export const versionOfVariant = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	variant: string,
): HeldVersion | undefined =>
	[...versionsOf(context, experiment).values()].find((version) =>
		version.variants.some((each) => each.name === variant),
	);
