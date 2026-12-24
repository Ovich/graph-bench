// A graph's whole pool for the tests of what is read of its cases: every one there ever was, each looked into.
import type { CasesFromPool } from "@graph-bench/contracts";
import type { Records } from "../records";
import { type PooledCases, pooledCases } from "./pool-cases";

/** Opened before any run was recorded. */
export const SINCE_EVER = { openedAt: new Date(0).toISOString() };

export const wholePool = (
	records: Records,
	graph: string,
	pick: CasesFromPool = { from: graph },
): PooledCases =>
	pooledCases(records, graph, pick, {
		...SINCE_EVER,
		only: pooledCases(records, graph, pick, SINCE_EVER).listed.map(
			({ name }) => name,
		),
	});
