// An experiment's versions (the compare spec §1): one `--why` on all its cases, and the original. An idea of before is read
// from the rounds it was sent in; a version from its requests, so its answers count whenever they were sent.
import {
	ideaKeyOf,
	type Mandate,
	type VersionKey,
} from "@graph-bench/contracts";
import { FEW } from "../lib/plural";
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
	newest: VariantRecord;
	/** Its place in the order they were first sent, from 1, kept once given; none for the original. */
	number?: number;
	/** As it is typed: `original`, or `v12`. */
	address: string;
	/** As it is said: `the original`, or `v12 "its words"`. */
	label: string;
}

/** A lab that asks something else, as one version, than another lab of its case: it counts as its own case. */
interface Apart {
	lab: string;
	other: string;
	of: string;
	key: VersionKey;
}

/** By key, in the order their first request was made. */
export const versionsOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): ReadonlyMap<VersionKey, HeldVersion> =>
	context.records.kept(`versions ${experiment.id}`, () =>
		readVersionsOf(context, experiment),
	);

/** What `--case` said of a lab; one opened on a variant is its lab's case; else a lab is its own. */
export function caseOf(
	context: ExperimentContext,
	name: string,
	named?: ReadonlyMap<string, string>,
): string {
	const { labs, variants } = context.records;
	const source = labs.get(name)?.source;
	const from =
		source?.from === "variant"
			? variants.get(source.variant.replace(/^v:/, ""))?.lab
			: undefined;
	return (
		named?.get(name) ??
		source?.case ??
		(from && from !== name ? caseOf(context, from, named) : name)
	);
}

const isOriginal = ({ key }: Apart) => key === ORIGINAL;
const wordsOf = ({ key }: Apart) =>
	key.startsWith("why:") ? `"${key.slice("why:".length)}"` : "one version";

/** Why labs cannot be the cases they would be named: two requests of one version would stand on one case. */
export const clashesOf = (
	context: ExperimentContext,
	named: ReadonlyMap<string, string>,
): string[] => [
	...new Set(
		context.records.experiments
			.list()
			.flatMap((each) => requestsIn(context, each, named).apart)
			.filter(({ lab, other }) => named.has(lab) || named.has(other))
			.map(
				(each) =>
					`${each.other} and ${each.lab} on ${each.of}: ${isOriginal(each) ? "their originals are" : `${wordsOf(each)} is`} two different requests`,
			),
	),
];

/** The labs of these versions that are not the case they were named, each with why. */
export function apartLines(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	among?: readonly HeldVersion[],
): string[] {
	const { apart } = context.records.kept(`requests ${experiment.id}`, () =>
		requestsIn(context, experiment),
	);
	const lines = apart
		.filter(
			({ lab }) =>
				!among ||
				among.some(({ variants }) => variants.some((each) => each.lab === lab)),
		)
		.map(
			(each) =>
				`${each.lab} counts as its own case, not ${each.of}: ${isOriginal(each) ? "its original" : wordsOf(each)} is another request there than in ${each.other}`,
		);
	return lines.length > FEW
		? [...lines.slice(0, FEW), `and ${lines.length - FEW} more labs`]
		: lines;
}

/** Every request the experiment holds, oldest first, with its version and case; a version has one request on a case. */
function requestsIn(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	named?: ReadonlyMap<string, string>,
) {
	const { variants } = context.records;
	const rounds = roundsOf(context, experiment.id);
	const sent = new Map<string, number>();
	for (const { variant, sentMs } of rounds)
		sent.set(variant, Math.min(sentMs, sent.get(variant) ?? sentMs));
	const found: { key: VersionKey; of: string; variant: VariantRecord }[] = [];
	for (const name of new Set(rounds.map((round) => round.lab))) {
		const requests = variants.ofLab(name).flatMap((variant) => {
			const facts = ideaFactsOf(context, variant.name);
			// the original's free answers may be older than the experiment
			return sent.has(variant.name) || facts.baseline
				? [{ variant, facts }]
				: [];
		});
		const of = caseOf(context, name, named);
		for (const { variant, facts } of requests) {
			const { baseline, ...words } = facts;
			const isAlone =
				facts.why !== undefined &&
				requests.filter((each) => each.facts.why === facts.why).length === 1;
			const key = baseline && !isAlone ? ORIGINAL : ideaKeyOf(words);
			found.push({ key, of, variant });
		}
	}
	const sentAt = ({ variant }: (typeof found)[number]) =>
		sent.get(variant.name) ?? Date.parse(variant.created);
	found.sort((x, y) => sentAt(x) - sentAt(y));
	// a lab's newest request of a version, the lab that asked it first before the others
	const newest = new Map(
		found.map((each) => [`${each.key}\u0000${each.variant.lab}`, each]),
	);
	const apart = new Map<string, Apart>();
	for (const held of Map.groupBy(
		newest.values(),
		({ key, of }) => `${key}\u0000${of}`,
	).values())
		for (const [at, { key, of, variant }] of held.entries()) {
			const other = held
				.slice(0, at)
				.find(
					(each) =>
						!apart.has(each.variant.lab) &&
						each.variant.snapshot !== variant.snapshot,
				)?.variant.lab;
			if (other && !apart.has(variant.lab))
				apart.set(variant.lab, { lab: variant.lab, other, of, key });
		}
	return {
		found: found.map((each) =>
			apart.has(each.variant.lab)
				? {
						...each,
						// its name may be the very case it leaves
						of:
							each.variant.lab === each.of
								? `lab:${each.of}`
								: each.variant.lab,
					}
				: each,
		),
		apart: [...apart.values()],
	};
}

function readVersionsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): ReadonlyMap<VersionKey, HeldVersion> {
	const { found } = context.records.kept(`requests ${experiment.id}`, () =>
		requestsIn(context, experiment),
	);
	const versions = [...Map.groupBy(found, (each) => each.key)];
	const numbers = context.records.experiments.numbered(
		experiment.id,
		versions.flatMap(([key]) => (key === ORIGINAL ? [] : [key])),
	);
	return new Map(
		versions.map(([key, held]) => {
			const variants = held.map((each) => each.variant);
			const newest = variants.at(-1) as VariantRecord;
			const number = numbers.get(key);
			const address = number === undefined ? ORIGINAL : `v${number}`;
			const name =
				number === undefined
					? "the original"
					: key.startsWith("why:")
						? key.slice("why:".length)
						: `v:${newest.name}`;
			const label = number === undefined ? name : `${address} "${name}"`;
			const cases = new Map(held.map((each) => [each.of, each.variant]));
			return [
				key,
				{
					key,
					name,
					cases,
					variants,
					newest,
					...(number === undefined ? {} : { number }),
					address,
					label,
				},
			];
		}),
	);
}

/** A version as typed: `original`, its number, `v12`, or any of its requests, `v:<variant>`. */
export const versionTyped = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	typed: string,
): HeldVersion | undefined =>
	/^(original|v\d+)$/.test(typed)
		? [...versionsOf(context, experiment).values()].find(
				(version) => version.address === typed,
			)
		: versionOfVariant(context, experiment, typed.replace(/^v:/, ""));

/** What a judge grades of the rubric; a script's checks are not shown to it. */
export const criteriaOf = ({
	checks = [],
}: Pick<Mandate, "checks">): { name: string; asks: string }[] =>
	checks
		.filter((check) => check.by === "judge")
		.map(({ name, passesWhen }) => ({ name, asks: passesWhen }));

/** The version a variant is a request of; undefined when it is none of the experiment's. */
export const versionOfVariant = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	variant: string,
): HeldVersion | undefined =>
	[...versionsOf(context, experiment).values()].find((version) =>
		version.variants.some((each) => each.name === variant),
	);

/** A lab's request of a version, its newest. */
export const requestOf = (
	version: HeldVersion,
	lab: string,
): string | undefined =>
	version.variants.findLast((each) => each.lab === lab)?.name;
