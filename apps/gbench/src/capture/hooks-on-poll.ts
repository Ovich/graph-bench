// The hook each attached server's process loaded, for a page's poll (P-1). The process probe it needs (on Windows a
// PowerShell process table and netstat, ~0.9 s, blocking) held the instance's loop for seconds under a few pollers. A
// poll reads it once per change of the hook loads or the servers asked; past two seconds it answers with the last
// reading and reads again in the background, without blocking, as the poll's CLI status reuses its own (cli-status.ts).
import { listenersSoon, processTableSoon } from "../lib/process-table";
import {
	type ProcessProbe,
	serversOfPids,
	systemProbe,
} from "./capture-writers";
import { hookLoadsOf } from "./hook-files";

/** How long a reading is answered as it is before it is read again in the background. */
const REREAD_AFTER_MS = 2_000;
/** Readings kept, one per set of servers and hook loads; past it they are all dropped and read again. */
const READINGS_KEPT = 32;

interface Reading {
	at: number;
	hooked: Map<string, string>;
	isRereading: boolean;
}

const readings = new Map<string, Reading>();

/** The hook of each server among `serverUrls` whose process tree holds a process that loaded it. */
export function hooksOfLoads(
	loads: Map<number, string>,
	serverUrls: string[],
	probe: ProcessProbe = systemProbe,
): Map<string, string> {
	return new Map(
		serversOfPids([...loads.keys()], serverUrls, probe).flatMap(
			({ pid, server }) => {
				const hook = loads.get(pid);
				return server && hook ? [[server, hook] as const] : [];
			},
		),
	);
}

/** The system's process table and listeners, read without holding the loop, as a probe answering from that reading. */
async function systemProbeSoon(): Promise<ProcessProbe> {
	const [listeners, table] = await Promise.all([
		listenersSoon(),
		processTableSoon(),
	]);
	const parents = new Map(table.map(({ pid, ppid }) => [pid, ppid]));
	return {
		listeningPid: (port) =>
			listeners.find((listener) => listener.port === port)?.pid ?? null,
		parents: () => parents,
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
		probeSoon = systemProbeSoon,
		clock = Date.now,
	}: PollProbes = {},
): Map<string, string> {
	const loads = hookLoadsOf();
	if (loads.size === 0) return new Map();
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
