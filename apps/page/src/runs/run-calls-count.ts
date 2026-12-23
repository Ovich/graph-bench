// G-5: a run's calls counted once for the header and the Calls page: the rows' model calls once they are read, the run's
// own read until then. The two reads come back at different moments while a run goes on; one count shows for both.
import {
	type CallRow,
	isModelCall,
	type RunDetail,
} from "@graph-bench/contracts";

/** The run as the header and the Calls page show it: its calls those of its rows once read. */
export function runCountedFromRows(
	run: RunDetail | undefined,
	rows: readonly CallRow[],
	rowsRead: boolean,
): RunDetail | undefined {
	if (!run || !rowsRead) return run;
	const calls = rows.filter(isModelCall).length;
	return calls === run.calls ? run : { ...run, calls };
}
