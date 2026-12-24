// An experiment's cases as its file asks them (store-capture §3): one step's recorded inputs, or a whole graph's pool.
import type { ExperimentCases, WorkOn } from "@graph-bench/contracts";
import type { CaseRecord, Records } from "../records";
import { caseSourcesOf } from "./case-sources";
import type { ListedCase } from "./fair-order";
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
	const { only = [], ...open } = asked;
	const found = recordedCases(
		records,
		folder,
		{ graph, step },
		caseSourcesOf(cases.from) ?? [],
		open,
	);
	return {
		...found,
		cases: found.cases.filter(({ name }) => only.includes(name)),
		listed: listedOf(found.cases),
	};
}

/** Cases read whole already, as one is chosen by. */
function listedOf(cases: readonly CaseRecord[]): ListedCase[] {
	const threads = threadsOf(cases);
	return cases.map(({ name, sourceRun, startedAt }) => ({
		name,
		run: sourceRun,
		conversation: threads.get(name) ?? name,
		startedAt,
	}));
}
