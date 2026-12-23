// The replays an experiment holds of a version that count towards what is asked now: run on to the step finally seen.
// Those made to confirm it on cases worked on are a set of their own.
import type { ExperimentRecord, Records } from "../records";
import { finalStepOf } from "./final-step";

type HeldReplay = ReturnType<Records["experiments"]["held"]>[number];

export function heldReplays(
	records: Records,
	{ n, setup }: ExperimentRecord,
	isFresh = false,
): HeldReplay[] {
	const through = finalStepOf(setup.file.read);
	const fresh = new Set(setup.fresh);
	const held = records.experiments
		.held(n)
		.filter(({ sampleId }) => fresh.has(sampleId) === isFresh);
	const counted = new Set(
		records.samples
			.headsNamed(held.map(({ sampleId }) => sampleId))
			.filter((each) => !through || each.through === through)
			.map(({ id }) => id),
	);
	return held.filter(({ sampleId }) => counted.has(sampleId));
}

/** What a count of replays is asked on: its cases, the versions, how many a case, the step run on to, fresh or not. */
interface ReplaysCounted {
	n: number;
	cases: readonly string[];
	versions: readonly string[];
	replays: number;
	through?: string;
	isFresh?: boolean;
	/** A line sending fresh replays needs new ones: none a comparison already read counts. The round counts what it holds. */
	isUnreadOnly?: boolean;
}

/**
 * The replays held that count towards those asked: on to the step asked, of the set asked (fresh or not), and, asked, none
 * a comparison already read. One rule, for what a line sends and for what the round counts in.
 */
function countedHeld(
	records: Records,
	{
		n,
		through,
		isFresh = false,
		isUnreadOnly = false,
	}: Pick<ReplaysCounted, "n" | "through" | "isFresh" | "isUnreadOnly">,
): HeldReplay[] {
	const held = records.experiments.held(n);
	const fresh = new Set(records.experiments.get(n)?.setup.fresh);
	const read = isUnreadOnly
		? records.comparisons.readSamples(n)
		: new Set<string>();
	const headOf = new Map(
		records.samples
			.headsNamed(held.map(({ sampleId }) => sampleId))
			.map((each) => [each.id, each]),
	);
	return held.filter(
		({ sampleId }) =>
			fresh.has(sampleId) === isFresh &&
			!read.has(sampleId) &&
			headOf.get(sampleId)?.through === through,
	);
}

/** How many of the replays asked are in: each case and version counts up to `replays`, never past it. */
export function replaysInOf(
	records: Records,
	asked: ReplaysCounted,
): { done: number; of: number; held: HeldReplay[] } {
	const cases = new Set(asked.cases);
	const versions = new Set(asked.versions);
	const held = countedHeld(records, asked).filter(
		(each) => cases.has(each.caseName) && versions.has(each.version),
	);
	const byCase = new Map<string, number>();
	for (const { caseName, version } of held) {
		const key = `${caseName}\n${version}`;
		byCase.set(key, (byCase.get(key) ?? 0) + 1);
	}
	return {
		done: [...byCase.values()].reduce(
			(sum, count) => sum + Math.min(count, asked.replays),
			0,
		),
		of: cases.size * versions.size * asked.replays,
		held,
	};
}

/** What a line sending replays counts in: fresh ones it sends must be new, so none a comparison read counts (one rule with
 * the round's otherwise). */
export const lineHeld = (
	records: Records,
	asked: Pick<ReplaysCounted, "n" | "through" | "isFresh">,
) => countedHeld(records, { ...asked, isUnreadOnly: asked.isFresh ?? false });

/** How far a line is: the round's count of the replays it asked, on its cases and the versions it lacked any of. */
export const lineReplaysInOf = (
	records: Records,
	asked: Omit<ReplaysCounted, "cases" | "versions" | "isUnreadOnly"> & {
		cases: readonly { name: string }[];
	},
	versions: readonly string[],
) =>
	replaysInOf(records, {
		...asked,
		isUnreadOnly: asked.isFresh ?? false,
		cases: asked.cases.map(({ name }) => name),
		versions,
	});
