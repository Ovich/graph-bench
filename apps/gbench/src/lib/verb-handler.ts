// What the instance hands every verb's handler, and a handler's shape (see-graph#D39, c1-F1, F18): features fix `R`
// with their records, so lib/ names no feature and the route table stays the only crossing.
import type { SendKey, VerbAnswer, VerbRequest } from "@graph-bench/contracts";

export interface VerbContext<R> {
	/** The project's folder in the checkout the command runs in (its real path). */
	folder: string;
	/** The instance's time, injected so a test can pin it. */
	clock: () => Date;
	/** `GBENCH_ATTACH_AUTHORIZATION` as the instance read it at its start (see-graph#D13); never stored or printed. */
	authHeader: string | undefined;
	/** The page's address, `http://localhost:<port>/`; absent outside an instance. */
	pageUrl?: string;
	/** The folder's records; the instance is their only writer (see-graph#D10). */
	records: R;
	/** key-per-send#1251: a `resend`'s key from the calling shell and its command as typed, for that act only; never stored. */
	send?: SendKey;
	command?: string;
	/** How long a `resend`, or an experiment's line, holds its answer, in a test; its own bound otherwise. */
	boundMs?: number;
	/** The folder the command was typed in; absent, the project's: what `pathFromCaller` makes a printed path relative to. */
	callerFolder?: string;
	/** Lines an answer ends with, said by what it read on the way (`@last` of another checkout). */
	notes?: string[];
	/** A line its caller shows at once, before the answer; absent where the caller waits for the answer alone. */
	say?: (line: string) => void;
	/** The addresses tried while nothing is attached, in a test; the Agent Server's own otherwise. */
	defaultServers?: readonly string[];
	/** The dev servers running on the machine, in a test; the process list's own otherwise. */
	runningServers?: () => Promise<{ urls: string[]; folder?: string }[]>;
	/** The checkouts using the bench, when an instance serves them. */
	checkouts?: {
		several(): boolean;
		/** Whether the checkout uses the bench now: after its `--stop`, until it does again. */
		uses(folder: string): boolean;
		/** The checkouts recording with no command of their own: their hooks write, the ticks of those in use keep it. */
		unwatched(): VerbContext<R>[];
		/** Whether another checkout in use than `folder` has the graph up: it is the project's, so it is served still. */
		isUpElsewhere(folder: string, graphId: string): boolean;
		/** The checkout a server is attached from. */
		ownerOf(url: string): string | undefined;
	};
	/** The instance stays up until this work ends, its verb answered or not; absent outside an instance. */
	holdFor?: (work: Promise<unknown>) => void;
}

export type VerbHandler<R> = (
	context: VerbContext<R>,
	request: VerbRequest,
) => Promise<VerbAnswer>;
