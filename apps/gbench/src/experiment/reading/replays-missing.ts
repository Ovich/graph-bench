// The replays an experiment still lacks of those asked, taken first from other experiments of the same work, and what those
// to pay for are reckoned to cost.
import { CasesReading } from "../../cases/reading";
import type {
	CaseRecord,
	ExperimentRecord,
	HeldSample,
	RecordsReader,
} from "../../records/reader";
import type { ReplaySender, ReplaysAsked } from "../replays";
import { ownPrefix, stepText } from "./experiment-state";
import { finalStepOf } from "./final-step";

export interface ToReplay {
	found: CaseRecord;
	version: string;
	k: number;
	/** A sample of another experiment, held as it is. */
	reused?: string;
	/** The rate limits it met, and when the first was. */
	limited?: { times: number; sinceMs: number };
}

/** Whether a replay was made for an experiment on the same graph and step (a case's name is its graph's), set aside by none: those may be of another input. */
function sameWorkAs(
	records: RecordsReader,
	n: number,
): (id: string) => boolean {
	const workOf = (experiment: number) => {
		const work = records.experiments.get(experiment)?.setup.file.read.workOn;
		return work && stepText(work);
	};
	const own = workOf(n);
	const works = new Map<number, string | undefined>();
	const setAside = new Set(
		records.experiments.list().flatMap(({ n: by, setup }) => {
			const { replays = {} } = setup.startedOver ?? {};
			return Object.keys(replays).length
				? records.experiments
						.heldEver(by)
						.filter(({ caseName, k }) => k <= (replays[caseName] ?? 0))
						.map(({ sampleId }) => sampleId)
				: [];
		}),
	);
	return (id) => {
		if (setAside.has(id)) return false;
		const by = Number(/^exp:(\d+)\//.exec(id)?.[1]);
		if (!works.has(by)) works.set(by, workOf(by));
		return works.get(by) === own;
	};
}

/** What a version's replays still lack of those asked of it, each case by how many. */
export function lackingOn(
	records: RecordsReader,
	{ n, setup }: Pick<ExperimentRecord, "n" | "setup">,
	version: string,
	wanted: ReadonlyMap<string, number>,
): ToReplay[] {
	const through = finalStepOf(setup.file.read);
	return replaysMissing(records, {
		n,
		cases: CasesReading.named(records, n, [...wanted.keys()]),
		versions: [version],
		replaysOf: (_, name) => wanted.get(name) ?? 0,
		...(through ? { through } : {}),
	});
}

/** What is missing of the replays asked; a version's are first taken from other experiments, its code the same. */
export function replaysMissing(
	records: RecordsReader,
	{
		n,
		cases,
		versions,
		replaysOf,
		through,
	}: Omit<ReplaysAsked, "againLine" | "atOnce">,
): ToReplay[] {
	const held = records.experiments.heldEver(n);
	const startedOver = records.experiments.get(n)?.setup.startedOver?.replays;
	const heldIds = new Set(held.map((each) => each.sampleId));
	const isOfSameWork = sameWorkAs(records, n);
	const headOf = new Map(
		records.samples.headsNamed([...heldIds]).map((each) => [each.id, each]),
	);
	return cases.flatMap((found) =>
		versions.flatMap((version) => {
			const record = records.versions.get(version);
			const its = held.filter(
				(each: HeldSample) =>
					each.caseName === found.name && each.version === version,
			);
			const before = startedOver?.[found.name] ?? 0;
			const counted = its.filter(
				({ sampleId, k }) =>
					k > before && headOf.get(sampleId)?.through === through,
			);
			// reset, it asked for new ones
			const reusable =
				record && !before
					? records.samples
							.headsOf(found.name, version)
							.filter(
								(each) =>
									each.through === through &&
									!each.id.startsWith(ownPrefix(n)) &&
									isOfSameWork(each.id) &&
									!heldIds.has(each.id) &&
									each.commit === record.commit,
							)
							.map((each) => each.id)
					: [];
			const last = Math.max(before, ...its.map((each) => each.k));
			return Array.from(
				{
					length: Math.max(0, replaysOf(version, found.name) - counted.length),
				},
				(_, at): ToReplay => ({
					found,
					version,
					k: last + at + 1,
					...(reusable[at] ? { reused: reusable[at] } : {}),
				}),
			);
		}),
	);
}

/** What a replay may cost, in dollars. */
type PriceOfReplay = (each: Pick<ToReplay, "found" | "version">) => number;

/**
 * V1-53: a version's replays at its own price once it has some: as its case's recorded calls cost, times how much dearer
 * or cheaper its replays came to than theirs; none in, as recorded. A crash, cut short, says nothing of a price.
 */
export function ownPricesOf(
	records: RecordsReader,
	n: number,
	sender: Pick<ReplaySender, "estimate">,
): PriceOfReplay {
	const held = records.experiments.heldEver(n);
	const recorded = new Map<string, number>();
	const recordedOf = (found: CaseRecord) => {
		const known = recorded.get(found.name) ?? sender.estimate(found).cost;
		recorded.set(found.name, known);
		return known;
	};
	const paidOn = (version: string): PriceOfReplay => {
		const its = records.samples
			.headsNamed(
				held.flatMap((each) =>
					each.version === version ? [each.sampleId] : [],
				),
			)
			.filter(({ isFailed, cost }) => !isFailed && cost > 0);
		const paid = its.reduce((sum, { cost }) => sum + cost, 0);
		if (!paid) return ({ found }) => recordedOf(found);
		const asRecorded = its.reduce((sum, { caseName }) => {
			const found = records.cases.get(n, caseName);
			return sum + (found ? recordedOf(found) : 0);
		}, 0);
		return asRecorded
			? ({ found }) => (recordedOf(found) * paid) / asRecorded
			: () => paid / its.length;
	};
	const prices = new Map<string, PriceOfReplay>();
	return (each) => {
		const own = prices.get(each.version) ?? paidOn(each.version);
		prices.set(each.version, own);
		return own(each);
	};
}

/** How many cases still miss replays that are paid for, and what those are reckoned to cost; no figure with a model of no price. */
export function toPayFor(
	records: RecordsReader,
	asked: Parameters<typeof replaysMissing>[1],
	sender: Pick<ReplaySender, "estimate">,
): { cases: number; dollars?: number } {
	const missing = replaysMissing(records, asked).filter(
		({ reused }) => !reused,
	);
	const cases = new Set(missing.map(({ found }) => found.name)).size;
	if (missing.some(({ found }) => sender.estimate(found).unpricedModels.length))
		return { cases };
	const priceOf = ownPricesOf(records, asked.n, sender);
	return {
		cases,
		dollars: missing.reduce((sum, each) => sum + priceOf(each), 0),
	};
}
