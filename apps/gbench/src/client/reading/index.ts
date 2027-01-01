// client (one-design#D3, #D4, #D5): what a run gave and got back through its custom stream events, read from the
// records for the page's Client tool and told by the CLI's `show --client`. Reads only the records.
import { readClient } from "./client-reading";
import {
	showClientOfRun,
	showClientOfThread,
	showClientOut,
} from "./client-show";

export type {
	ClientIn,
	ClientMatch,
	ClientOut,
	ClientReading,
} from "./client-types";

export const Client = {
	/** A run's `{in, out, output}`; undefined when the run is not in the records. */
	read: readClient,
	/** `show <run> --client [--kind]` (one-design#D5). */
	showRun: showClientOfRun,
	/** `show <graph>/thread:<id> --client`: each run of the thread. */
	showThread: showClientOfThread,
	/** `show <run>/client/out/<n>`: one event whole. */
	showOut: showClientOut,
};
