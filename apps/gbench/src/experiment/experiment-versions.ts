// An experiment's versions (the compare spec §1): one `--why` on all its cases, and the original. An idea of before is read
// from the rounds it was sent in; a version from its requests, so its answers count whenever they were sent.
import {
	type Criterion,
	ideaKeyOf,
	type MandateRubric,
	type VersionKey,
} from "@graph-bench/contracts";
import type { ExperimentRecord, VariantRecord } from "../records";
import {
	ideaFactsOf,
	type RecordsContext,
	roundsOf,
} from "./experiment-rounds";

export const ORIGINAL: VersionKey = "original";

export interface HeldVersion {
	key: VersionKey;
	/** Its words, or `the original`; with neither, its newest variant's address. */
	name: string;
	/** Its newest request, by case. */
	cases: ReadonlyMap<string, VariantRecord>;
	/** The case each of its labs is. */
	caseOfLab: ReadonlyMap<string, string>;
	/** Every request it was sent as, oldest first. */
	variants: readonly VariantRecord[];
	newest: VariantRecord;
	/** Its place in the order they were first sent, from 1, kept once given; none for the original. */
	number?: number;
	/** Of its labs, those that are not the case they were named, each with why: another lab asked it something else there. */
	apart: readonly string[];
	/** As it is typed: `original`, or `v12`. */
	address: string;
	/** As it is said: `the original`, or `v12 "its words"`. */
	label: string;
}

/** What is said of those labs, each once, over several versions. */
export const apartOf = (versions: Iterable<HeldVersion>): string[] => [
	...new Set([...versions].flatMap(({ apart }) => apart)),
];

/** By key, in the order their first request was made; `named`: as if that lab were that case. */
export const versionsOf = (
	context: RecordsContext,
	experiment: ExperimentRecord,
	named?: { lab: string; of: string },
): ReadonlyMap<VersionKey, HeldVersion> =>
	context.records.kept(
		`versions ${experiment.id} ${JSON.stringify(named)}`,
		() => readVersionsOf(context, experiment, named),
	);

function readVersionsOf(
	context: RecordsContext,
	experiment: ExperimentRecord,
	named?: { lab: string; of: string },
): ReadonlyMap<VersionKey, HeldVersion> {
	const { labs, variants } = context.records;
	const rounds = roundsOf(context, experiment.id);
	const sent = new Map<string, number>();
	for (const { variant, sentMs } of rounds)
		sent.set(variant, Math.min(sentMs, sent.get(variant) ?? sentMs));
	/** What `--case` said of a lab; one opened on a variant is its lab's case; else a lab is its own. */
	const caseOf = (name: string): string => {
		const source = labs.get(name)?.source;
		const from =
			source?.from === "variant"
				? variants.get(source.variant.replace(/^v:/, ""))?.lab
				: undefined;
		if (name === named?.lab) return named.of;
		return source?.case ?? (from && from !== name ? caseOf(from) : name);
	};
	const found: { key: VersionKey; of: string; variant: VariantRecord }[] = [];
	// recorded-cases (exp:28): the unedited request of one of the experiment's own cases is its original, whatever why
	// its draw was sent with; a lab outside the cases, sent with words of its own, stays that version
	const caseLabs = new Set(
		[experiment.mandate.cases?.of, experiment.mandate.cases?.testOf]
			.filter((each): each is string => typeof each === "string")
			.flatMap((of) =>
				of.startsWith("tag:")
					? labs.tagged(of.slice(4)).map((lab) => lab.name)
					: [of],
			),
	);
	for (const name of new Set(rounds.map((round) => round.lab))) {
		const requests = variants.ofLab(name).flatMap((variant) => {
			const facts = ideaFactsOf(context, variant.name);
			// the original's free answers may be older than the experiment
			return sent.has(variant.name) || facts.baseline
				? [{ variant, facts }]
				: [];
		});
		const of = caseOf(name);
		for (const { variant, facts } of requests) {
			const { baseline, ...words } = facts;
			const isAlone =
				facts.why !== undefined &&
				requests.filter((each) => each.facts.why === facts.why).length === 1;
			const key =
				baseline && (!isAlone || caseLabs.has(name))
					? ORIGINAL
					: ideaKeyOf(words);
			found.push({ key, of, variant });
		}
	}
	const sentAt = ({ variant }: (typeof found)[number]) =>
		sent.get(variant.name) ?? Date.parse(variant.created);
	found.sort((x, y) => sentAt(x) - sentAt(y));
	// on one case a version has one request: a later lab that asks another counts as its own case
	const apart = new Map<string, string>();
	const byCase = Map.groupBy(found, ({ key, of }) => `${key}\u0000${of}`);
	for (const held of byCase.values()) {
		const asked = new Map(
			held.map(({ variant }) => [variant.lab, variant.snapshot]),
		);
		for (const { key, of, variant } of held) {
			const { lab } = variant;
			const first = [...asked.keys()].find((each) => !apart.has(each)) ?? lab;
			const what = key === ORIGINAL ? key : `"${key.replace(/^why:/, "")}"`;
			if (!apart.has(lab) && asked.get(first) !== asked.get(lab))
				apart.set(
					lab,
					`the ${what} of ${lab} is another request than ${first}'s: ${lab} counts as its own case, not ${of}`,
				);
		}
	}
	// not its name alone: that may be the very case it leaves
	for (const each of found)
		if (apart.has(each.variant.lab)) each.of = `own-${each.variant.lab}`;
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
					caseOfLab: new Map(held.map((each) => [each.variant.lab, each.of])),
					variants,
					apart: variants.flatMap(({ lab }) => apart.get(lab) ?? []),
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
	context: RecordsContext,
	experiment: ExperimentRecord,
	typed: string,
): HeldVersion | undefined =>
	/^(original|baseline|v\d+)$/.test(typed)
		? [...versionsOf(context, experiment).values()].find(
				// `baseline`: the experiment's unchanged call, as a draft names it
				(version) => version.address === typed.replace("baseline", ORIGINAL),
			)
		: versionOfVariant(context, experiment, typed.replace(/^v:/, ""));

/** A version that is none of the experiment's, said with the numbers it has: `no v12 in exp:2 (v1–v10)`. */
export function noVersionWords(
	context: RecordsContext,
	experiment: ExperimentRecord,
	typed: string,
): string {
	const numbers = [...versionsOf(context, experiment).values()].flatMap(
		({ number }) => (number === undefined ? [] : [number]),
	);
	const held = numbers.length
		? numbers.length === 1
			? `v${numbers[0]}`
			: `v${Math.min(...numbers)}–v${Math.max(...numbers)}`
		: "no version sent yet";
	return `no ${typed} in exp:${experiment.id} (${held})`;
}

/** The cases the versions were tried on, of every case the experiment has (the original's among them): one count, CLI and page. */
export function caseCountsOf(
	context: RecordsContext,
	experiment: ExperimentRecord,
): { tried: number; of: number } {
	const versions = [...versionsOf(context, experiment).values()];
	// a lab that asks another request than its case counts apart (`own-<lab>`): one probe, not a case of the set
	const named = (version: HeldVersion) =>
		[...version.cases.keys()].filter((key) => !key.startsWith("own-"));
	return {
		// the most cases one version was tried on: what "on N cases" means beside the versions
		tried: Math.max(
			0,
			...versions
				.filter(({ number }) => number !== undefined)
				.map((version) => named(version).length),
		),
		of: new Set(versions.flatMap(named)).size,
	};
}

/** What a judge grades of the rubric; a script's checks are not shown to it. */
export const criteriaOf = (
	rubric: Pick<MandateRubric, "checks"> | undefined,
): Criterion[] =>
	(rubric?.checks ?? []).flatMap(
		({
			name,
			passesWhen,
			guardrail,
			scale,
			grader,
			brief,
			threshold,
			examples,
		}) =>
			grader === "script"
				? []
				: [
						{
							name,
							asks: passesWhen,
							...(guardrail ? { guardrail } : {}),
							...(threshold ? { threshold } : {}),
							grader,
							...(scale ? { scale } : {}),
							...(brief ? { brief } : {}),
							...(examples ? { examples } : {}),
						},
					],
	);

/** The version a variant is a request of; undefined when it is none of the experiment's. */
export const versionOfVariant = (
	context: RecordsContext,
	experiment: ExperimentRecord,
	variant: string,
): HeldVersion | undefined =>
	[...versionsOf(context, experiment).values()].find((version) =>
		version.variants.some((each) => each.name === variant),
	);

/** A version's answers numbered in the order they were sent, over all its cases, by variant and try: "v9 call 4". */
export const callsOf = (
	context: RecordsContext,
	experiment: ExperimentRecord,
	key: VersionKey,
): ReadonlyMap<string, { call: number; sentAt: string }> =>
	context.records.kept(`calls ${experiment.id} ${key}`, () => {
		const version = versionsOf(context, experiment).get(key);
		const sent = context.records.tries.sentOf(
			version?.variants.map(({ name }) => name) ?? [],
		);
		return new Map(
			sent.map(({ variant, n, sentMs }, at) => [
				`${variant}/${n}`,
				{ call: at + 1, sentAt: new Date(sentMs).toISOString() },
			]),
		);
	});

/** A lab's request of a version, its newest. */
export const requestOf = (
	version: HeldVersion,
	lab: string,
): string | undefined =>
	version.variants.findLast((each) => each.lab === lab)?.name;
