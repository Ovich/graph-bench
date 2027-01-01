import type { RunCode } from "@graph-bench/contracts";
import { codeWords } from "../../lib/code-words";
import type { RecordsReader } from "../../records/reader";

/** Where the run's code was, only when the project's runs come from several checkouts. */
export function codeOfRun(
	records: Pick<RecordsReader, "checkouts">,
	run: { branch?: string; commit: string; worktree: string },
): { code?: RunCode } {
	const at = records.checkouts.haveRunsOfSeveral() ? codeWords(run) : "";
	return at ? { code: { at, checkout: run.worktree } } : {};
}
