// An experiment's cases as its file asks them (store-capture §3): one step's recorded inputs, or a whole graph's pool.
import type { ExperimentCases, WorkOn } from "@graph-bench/contracts";
import type { Records } from "../records";
import { caseSourcesOf } from "./case-sources";
import { type PoolAsked, type PooledCases, pooledCases } from "./pool-cases";
import { type RecordedCases, recordedCases } from "./recorded-cases";

/** A step's cases, or a whole graph's with what its pool told. */
export type CasesFound = RecordedCases &
	Partial<Omit<PooledCases, keyof RecordedCases>>;

export const casesAsked = (
	records: Records,
	folder: string,
	{ graph, step }: WorkOn,
	cases: ExperimentCases,
	asked: PoolAsked,
): CasesFound =>
	step
		? recordedCases(
				records,
				folder,
				{ graph, step },
				caseSourcesOf(cases.from) ?? [],
				asked,
			)
		: pooledCases(records, graph, cases, asked);
