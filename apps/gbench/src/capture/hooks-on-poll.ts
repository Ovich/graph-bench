// The hook each attached server's process loaded, for a page's poll (P-1). The process probe it needs (on Windows a
// PowerShell process table and netstat, ~0.9 s, blocking) held the instance's loop for seconds under a few pollers. A
// poll reads it once per change of the hook loads or the servers asked; past two seconds it answers with the last
// reading and reads again in the background, without blocking, as the poll's CLI status reuses its own (cli-status.ts).
import { listenersSoon, processTableSoon } from "../lib/process-table";
import {
	livePidsIn,
	localListenersOf,
	type ProcessProbe,
	pidInTreeOf,
	systemProbe,
} from "./capture-writers";
import { hookLoadsOf } from "./hook-files";

/** How long a reading is answered as it is before it is read again in the background. */
const REREAD_AFTER_MS = 2_000;
/** Readings kept, one per set of servers and hook loads; past it they are all dropped and read again. */
const READINGS_KEPT = 32;

interface Reading {
	at: number;
	hooked: ServerHooks;
	isRereading: boolean;
}

const readings = new Map<string, Reading>();

/**
 * Each server among `serverUrls` whose process is seen (a local listener), by URL: the hook a process of its tree loaded
 * (its load mark's folder), or null when none did (V3-2c); a server whose process can't be seen is absent.
 */
export type ServerHooks = Map<string, string | null>;

export function hooksOfLoads(
	loads: Map<number, string>,
	serverUrls: string[],
	probe: ProcessProbe = systemProbe,
): ServerHooks {
	const listeners = localListenersOf(serverUrls, probe);
	const parents =
		loads.size > 0 && listeners.length > 0
			? probe.parents()
			: new Map<number, number>();
	const loaders = [...loads.keys()];
	return new Map(
		listeners.map(({ url, pid }) => {
			const loader = pidInTreeOf(pid, loaders, parents);
			return [url, loader === undefined ? null : (loads.get(loader) ?? null)];
		}),
	);
}

/**
 * What the first reading of a bench asks the system, read without holding the loop: its processes, the slower of the two,
 * only where one alive loaded a hook or writes one of these capture folders, as nothing is asked of them otherwise.
 */
export const firstProbeSoon = (
	captureFolders: string[],
): Promise<ProcessProbe> =>
	systemProbeSoon(
		hookLoadsOf().size > 0 ||
			captureFolders.some((folder) => livePidsIn(folder).length > 0)
			? processTableSoon
			: async () => [],
	);

/** The system's process table and listeners, read without holding the loop, as a probe answering from that reading. */
async function systemProbeSoon(
	processes = processTableSoon,
): Promise<ProcessProbe> {
	const [listeners, table] = await Promise.all([listenersSoon(), processes()]);
	const parents = new Map(table.map(({ pid, ppid }) => [pid, ppid]));
	return {
		listeningPid: (port) =>
			listeners.find((listener) => listener.port === port)?.pid ?? null,
		parents: () => parents,
		startedAt: (pids) =>
			new Map(
				table
					.filter(({ pid }) => pids.includes(pid))
					.map(({ pid, startedMs }) => [pid, startedMs]),
			),
		commandLines: (pids) =>
			new Map(
				table
					.filter(({ pid }) => pids.includes(pid))
					.map(({ pid, command }) => [pid, command]),
			),
	};
}

interface PollProbes {
	/** Read at once, when no reading answers for these servers and loads. */
	probe?: ProcessProbe;
	/** Read in the background, when the reading is older than two seconds. */
	probeSoon?: () => Promise<ProcessProbe>;
	clock?: () => number;
}

/** `Capture.hooksOfServers` for a poll: the same answer, the process probe read only as the header says. */
export function hooksOfServersOnPoll(
	serverUrls: string[],
	{
		probe = systemProbe,
		probeSoon = () => systemProbeSoon(),
		clock = Date.now,
	}: PollProbes = {},
): ServerHooks {
	// V3-2c: read with no hook loads too: a server seen with none never loaded the hook
	if (serverUrls.length === 0) return new Map();
	const loads = hookLoadsOf();
	const key = JSON.stringify([
		[...serverUrls].sort(),
		[...loads].sort(([one], [other]) => one - other),
	]);
	const last = readings.get(key);
	if (!last) {
		if (readings.size >= READINGS_KEPT) readings.clear();
		const hooked = hooksOfLoads(loads, serverUrls, probe);
		readings.set(key, { at: clock(), hooked, isRereading: false });
		return hooked;
	}
	if (!last.isRereading && clock() - last.at >= REREAD_AFTER_MS)
		rereadInBackground(last, loads, serverUrls, probeSoon, clock);
	return last.hooked;
}

function rereadInBackground(
	reading: Reading,
	loads: Map<number, string>,
	serverUrls: string[],
	probeSoon: () => Promise<ProcessProbe>,
	clock: () => number,
): void {
	reading.isRereading = true;
	probeSoon()
		.then((probe) => {
			reading.hooked = hooksOfLoads(loads, serverUrls, probe);
		})
		// a probe refused (late, or no table): the last reading stands, read again at the next poll past two seconds
		.catch(() => undefined)
		.finally(() => {
			reading.at = clock();
			reading.isRereading = false;
		});
}
