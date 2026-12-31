// What the page's thread and the machinery that starts it say to each other: nothing the page shows crosses here (it is in
// the records), only the thread's own start, its open pages and its faults.
import type { ProcessFault } from "../lib/process-fault";

/** Said once to the thread, as it starts. */
export interface PageThreadStart {
	port: number;
	recordsPath: string;
	folder: string;
	/** `http://127.0.0.1:<port>`, where the machinery answers what is handed on. */
	machinery: string;
	startedAt: string;
}

export type PageThreadSays =
	| { kind: "listening"; port: number }
	/** The address can't be held: why, as `Bun.serve` said it. */
	| { kind: "refused"; message: string; code?: string }
	/** Pages open now. */
	| { kind: "pages"; open: number }
	| { kind: "fault"; fault: ProcessFault };
