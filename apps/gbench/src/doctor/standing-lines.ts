// What doctor says of the processes it does not run: the bench's instance as it stands, and the hook each attached
// server's own process loaded (T12).
import { basename, dirname } from "node:path";
import type { CaptureWriter } from "../capture";
import { captureHookPaths } from "../capture";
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
			return [`${at}  not running`];
	}
}

/** This build's hook, as a hook names itself (its folder's name). */
const thisBuildsHook = (): string =>
	basename(dirname(dirname(captureHookPaths().nodeHook)));

/** The hook a server loaded, said: this build's (or the repository's source), another's, one naming no version. */
const hookWords = (hook: string | null): string =>
	hook === thisBuildsHook() || hook === "source"
		? "this build"
		: hook === null
			? "hook of an older gbench"
			: `hook ${hook}`;

/**
 * `store capture: on · http://localhost:2024 hooked (this build), no graph call yet` (T39): from each attached server's
 * own capture state, the one its line above says; `(no hooked server running)` only where no server is hooked.
 */
export function storeCaptureOf(
	line: string,
	hooked: { server: string; hook?: string | null; called: boolean }[],
): string {
	if (!line.endsWith(": on")) return line;
	if (!hooked.length) return `${line} (no hooked server running)`;
	return `${line} · ${hooked
		.map(
			({ server, hook, called }) =>
				`${server} hooked${hook === undefined ? "" : ` (${hookWords(hook)})`}${called ? "" : ", no graph call yet"}`,
		)
		.join("; ")}`;
}

/**
 * What an attached server's own process loaded, when it is not this bench's hook with store capture: the bench's own
 * `store capture: on` says nothing of a server started with an older hook (its env file's NODE_OPTIONS).
 */
export function serverHookLines(
	writer: CaptureWriter,
	startCommand: string | undefined,
): string[] {
	const { loaded, server } = writer;
	if (!loaded || !server) return [];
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
