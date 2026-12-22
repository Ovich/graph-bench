// What doctor says of the processes it does not run: the bench's instance as it stands, and the hook each attached
// server's own process loaded (T12).
import { NO_CALL_SINCE_START, pythonStoreGapOf } from "@graph-bench/contracts";
import type { CaptureWriter } from "../capture";
import { hookBuildWords, olderHookLine, thisBuildsHook } from "../capture";
import type { InstanceStanding } from "../instance";

/** The instance as it stands: running (and how fast it answered), busy and with what, or not running; a fault it kept. */
export function instanceLines(instance: InstanceStanding | null): string[] {
	if (!instance) return ["instance  none for this folder yet"];
	const at = `instance  port ${instance.port}`;
	switch (instance.state) {
		case "running":
			return [
				`${at}  running (pid ${instance.pid}, answered in ${(instance.answeredMs / 1000).toFixed(2)} s)`,
				...(instance.fault
					? [`instance  kept a fault: ${instance.fault}`]
					: []),
			];
		case "busy":
			return [
				`${at}  busy (pid ${instance.pid}${instance.busyWith ? `, ${instance.busyWith}` : ""}): alive on its port, not answering yet`,
			];
		case "not-running":
			// T108b: said only where its record says it stopped itself, idle (graph-bench-connect#D3)
			return [
				`${at}  not running${instance.stoppedIdle ? " (it stops itself 2 min after its servers fall silent, 10 with none attached; any verb starts it)" : ""}`,
			];
	}
}

/**
 * `store capture: on · http://localhost:2024 hooked (this build), no graph call since it started` (T39): from each attached server's
 * own capture state, the one its line above says.
 */
export function storeCaptureOf(
	line: string,
	hooked: { server: string; hook?: string | null; called: boolean }[],
): string {
	if (!line.endsWith(": on") || !hooked.length) return line;
	return `${line} · ${hooked
		.map(
			({ server, hook, called }) =>
				`${server} hooked${hook === undefined ? "" : ` (${hookBuildWords(hook)})`}${called ? "" : `, ${NO_CALL_SINCE_START}`}`,
		)
		.join("; ")}`;
}

/** V4-1: the store capture line, with why a Python graph's store is never captured where the project serves one. */
export const withPythonStoreGap = (
	line: string,
	pythonGraphs: readonly string[],
): string =>
	pythonGraphs.length ? `${line} · ${pythonStoreGapOf(pythonGraphs)}` : line;

/**
 * What an attached server's own process loaded, when it is not this bench's hook with store capture: the bench's own
 * `store capture: on` says nothing of a server started with an older hook (its env file's NODE_OPTIONS).
 */
export function serverHookLines(
	writer: CaptureWriter,
	startCommand: string | undefined,
): string[] {
	const { loaded, server } = writer;
	// T103: an app, not the attached server, on another build's hook
	if (!server) return olderHookLine(writer.pid, loaded?.hook);
	if (!loaded) return [];
	const ours = thisBuildsHook();
	const isOurs = loaded.hook === ours || loaded.hook === "source";
	if (isOurs && !loaded.storeOff) return [];
	const hook =
		loaded.hook === null
			? "hook of an older gbench (it names no version)"
			: `hook ${loaded.hook}`;
	const store = loaded.storeOff
		? `no store capture (${loaded.storeOff})`
		: loaded.hook === null
			? "no store capture"
			: `not this bench's (${ours})`;
	return [
		`server ${server}: ${hook}, ${store}: start it with gbench record ${startCommand ?? "<its command>"}`,
	];
}
