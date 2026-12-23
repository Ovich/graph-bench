// An experiment's cases as its file asks them (store-capture §3): one step's recorded inputs, or a whole graph's pool.
import type { ExperimentCases, WorkOn } from "@graph-bench/contracts";
import type { CaseRecord, Records } from "../records";
import { caseSourcesOf } from "./case-sources";
import { inFairOrder, type ListedCase } from "./fair-order";
import { type PoolAsked, type PooledCases, pooledCases } from "./pool-cases";
import { type RecordedCases, recordedCases } from "./recorded-cases";
import { threadsOf } from "./threads";

/** A step's cases, or a whole graph's with what its pool told. */
export type CasesFound = RecordedCases &
	Pick<PooledCases, "listed"> &
	Partial<Omit<PooledCases, keyof RecordedCases>>;

export function casesAsked(
	records: Records,
	folder: string,
	{ graph, step }: WorkOn,
	cases: ExperimentCases,
	asked: PoolAsked,
): CasesFound {
	if (!step) return pooledCases(records, graph, cases, asked);
	const { only } = asked;
	const found = recordedCases(
		records,
		folder,
		{ graph, step },
		caseSourcesOf(cases.from) ?? [],
		(name) => asked.isKept && (!only || only.includes(name)),
	);
	return {
		...found,
		...(only
			? { cases: found.cases.filter(({ name }) => only.includes(name)) }
			: {}),
		listed: listedOf(records, found.cases, cases.balance),
	};
}

/** Cases read whole already, as one is chosen by, in the fair order. */
export function listedOf(
	records: Records,
	cases: readonly CaseRecord[],
	balance?: string,
): ListedCase[] {
	const threads = threadsOf(cases);
	const [first] = cases;
	const tagsOf = new Map(
		(first ? records.poolOf(first.graph) : []).map((each) => [
			each.case,
			each.tags,
		]),
	);
	return inFairOrder(
		cases.map(({ name, sourceRun, startedAt }) => ({
			name,
			run: sourceRun,
			tags: tagsOf.get(sourceRun) ?? [],
			conversation: threads.get(name) ?? name,
			startedAt,
		})),
		balance,
	);
}
