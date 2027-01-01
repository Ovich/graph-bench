// When the instance ends by itself (graph-bench-connect#D3, #D8, #D20): no page open, no verb in progress, and its
// servers silent and nothing come for 2 min, or none attached and nothing came for 10 min. Hides the clocks and the counts.
import { Discovery } from "../discovery";
import type { InstanceContext } from "./verb-routes";

/** The idle durations (graph-bench-connect#D3); a test passes shorter ones. */
const IDLE_AFTER_SERVERS_SILENT_MS = 2 * 60_000;
const IDLE_AFTER_NOTHING_ATTACHED_MS = 10 * 60_000;
const LIFETIME_CHECK_EVERY_MS = 1_000;

interface IdleDurations {
	serversSilentMs: number;
	nothingAttachedMs: number;
}

/** What the rule reads at one check (graph-bench-connect#D20). */
export interface InstanceUse {
	openPages: number;
	verbsInProgress: number;
	serversAttached: boolean;
	/** Versions' servers are kept up for the next line (runs-cases-waves S20.2): an agent reads between two. */
	serversKept: boolean;
	/** The last moment one of them was in use. */
	lastKeptUseMs: number;
	/** The last up check of any attached server, or the attach of one that never answered. */
	lastServerAnswerMs: number | undefined;
	/** The instance's start, or the last verb or page, whichever is latest. */
	lastUseMs: number;
}

export function isIdle(
	use: InstanceUse,
	nowMs: number,
	durations: IdleDurations,
): boolean {
	if (use.openPages > 0 || use.verbsInProgress > 0) return false;
	if (use.serversAttached && !use.serversKept)
		return (
			nowMs - Math.max(use.lastServerAnswerMs ?? nowMs, use.lastUseMs) >=
			durations.serversSilentMs
		);
	return nowMs - use.lastUseMs >= durations.nothingAttachedMs;
}

/** S20.2: the kept servers go as long after their last use as the bench itself with nothing attached, a page open or not. */
export const areServersUnused = (
	use: InstanceUse,
	nowMs: number,
	{ nothingAttachedMs }: IdleDurations,
): boolean => use.serversKept && nowMs - use.lastKeptUseMs >= nothingAttachedMs;

export interface InstanceLifetime {
	/** How many pages are open now. */
	pagesOpen(count: number): void;
	openPages(): number;
	verbStarted(): void;
	verbEnded(): void;
	/** Work that goes on past its verb's answer (a batch's queue, its sends) counts as a verb in progress until it ends. */
	holdFor(work: Promise<unknown>): void;
	serverAnswered(): void;
	stop(): void;
}

function start(
	context: InstanceContext,
	on: {
		onIdle(): void;
		pageOpened?(): void;
		/** Whether any checkout has a server attached; the context's own when not given. */
		serversAttached?(): boolean;
		/** The versions' servers kept up between two lines (runs-cases-waves S20.2). */
		keptServers?: {
			areUp(): boolean;
			/** A line at work, its judging too, or a run on one of them. */
			areInUse(): boolean;
			stop(): void;
		};
	},
	durations: IdleDurations = {
		serversSilentMs: IDLE_AFTER_SERVERS_SILENT_MS,
		nothingAttachedMs: IDLE_AFTER_NOTHING_ATTACHED_MS,
	},
): InstanceLifetime {
	const serversAttached =
		on.serversAttached ??
		(() => !Discovery.open(context.records, context).isEmpty());
	const now = () => context.clock().getTime();
	const use: InstanceUse = {
		openPages: 0,
		verbsInProgress: 0,
		serversAttached: false,
		serversKept: false,
		lastKeptUseMs: now(),
		lastServerAnswerMs: undefined,
		lastUseMs: now(),
	};
	const used = () => {
		use.lastUseMs = now();
	};
	const check = () => {
		use.serversAttached = serversAttached();
		use.serversKept = on.keptServers?.areUp() ?? false;
		if (on.keptServers?.areInUse()) use.lastKeptUseMs = now();
		if (areServersUnused(use, now(), durations)) on.keptServers?.stop();
		// D20: a server attached but never answering counts from its attach
		if (use.serversAttached && use.lastServerAnswerMs === undefined)
			use.lastServerAnswerMs = now();
		if (!use.serversAttached) use.lastServerAnswerMs = undefined;
		if (!isIdle(use, now(), durations)) return;
		clearInterval(timer);
		on.onIdle();
	};
	const timer = setInterval(check, LIFETIME_CHECK_EVERY_MS);
	const verbStarted = () => {
		use.verbsInProgress++;
		used();
	};
	const verbEnded = () => {
		use.verbsInProgress = Math.max(0, use.verbsInProgress - 1);
		used();
	};
	return {
		pagesOpen: (count) => {
			const isOneMore = count > use.openPages;
			use.openPages = count;
			if (isOneMore) on.pageOpened?.();
			used();
		},
		openPages: () => use.openPages,
		verbStarted,
		verbEnded,
		holdFor: (work) => {
			verbStarted();
			work.then(verbEnded, verbEnded);
		},
		serverAnswered: () => {
			use.lastServerAnswerMs = now();
		},
		stop: () => clearInterval(timer),
	};
}

export const Lifetime = { start };
