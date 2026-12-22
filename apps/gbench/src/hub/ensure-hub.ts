// Starting, joining and stopping the hub (index slice #1242 §4.4): a verb pings the index's port; equal or newer joins,
// older is stopped and started again, absent is started detached. A hub that cannot come up never fails the verb.
import type { HubPing } from "@graph-bench/contracts";
import { compareVersions, sameBuild } from "../instance";
import { GBENCH_VERSION } from "../lib/version";
import { hubUrlOf, removeHubRecord } from "./hub-record";

export const HUB_SERVE_VERB = "__serve-hub";
const PING_TIMEOUT_MS = 500;
const START_LIMIT_MS = 3_000;
const STOP_LIMIT_MS = 3_000;

interface HubDeps {
	benchHome: string;
	port: number;
	/** Starts `serve-hub <port>` detached; its pid. */
	spawn: (port: number) => number;
	/** The pid listening on a port, if any (to say who holds it). */
	listeningPid: (port: number) => number | null;
	version?: string;
	/** The CLI's dev build (`GBENCH_BUILD`), if any; a hub of another build at the same version is replaced. */
	build?: string;
}

export type HubState =
	| { running: true; url: string; version: string; pid: number }
	| { running: false; url: string; heldBy: number | null }
	/** T121: the port answers with another home's index: never linked as this one's. */
	| { running: false; otherHome: string; port: number };

async function hubPingAt(port: number): Promise<HubPing | null> {
	try {
		const response = await fetch(`http://127.0.0.1:${port}/_hub/ping`, {
			signal: AbortSignal.timeout(PING_TIMEOUT_MS),
		});
		if (!response.ok) return null;
		const ping = (await response.json()) as Partial<HubPing>;
		return typeof ping.version === "string" && typeof ping.pid === "number"
			? (ping as HubPing)
			: null;
	} catch {
		return null;
	}
}

/** Verbs that never start the hub (§4.4): it is their subject (`hub`), they need no bench (`projects`), or they only read (`doctor`); `--help`, `--version` and the hidden verbs are answered before. */
const HUB_EXEMPT_VERBS = new Set(["projects", "hub", "doctor"]);

export const startsHub = (verb: string) => !HUB_EXEMPT_VERBS.has(verb);

/** CI starts no hub: a test run leaves no process that lives until reboot. */
export { hubSkipped } from "../lib/home-hub";

async function until(
	check: () => Promise<boolean>,
	limitMs: number,
): Promise<boolean> {
	const end = Date.now() + limitMs;
	while (Date.now() < end) {
		if (await check()) return true;
		await Bun.sleep(100);
	}
	return check();
}

/** What doctor says of the hub: never starts it. */
export async function hubState(
	deps: Pick<HubDeps, "benchHome" | "port" | "listeningPid">,
): Promise<HubState> {
	const url = hubUrlOf(deps.port);
	const ping = await hubPingAt(deps.port);
	if (ping?.home !== undefined && ping.home !== deps.benchHome)
		return { running: false, otherHome: ping.home, port: deps.port };
	if (ping) return { running: true, url, version: ping.version, pid: ping.pid };
	return { running: false, url, heldBy: deps.listeningPid(deps.port) };
}

async function stopAt(port: number): Promise<boolean> {
	await fetch(`http://127.0.0.1:${port}/_hub/stop`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		signal: AbortSignal.timeout(PING_TIMEOUT_MS),
	}).catch(() => undefined);
	return until(async () => (await hubPingAt(port)) === null, STOP_LIMIT_MS);
}

/** `gbench hub stop`: "hub stopped" or "hub not running". */
export async function stopHub(
	deps: Pick<HubDeps, "benchHome" | "port">,
): Promise<"stopped" | "not running"> {
	if ((await hubPingAt(deps.port)) === null) {
		removeHubRecord(deps.benchHome);
		return "not running";
	}
	await stopAt(deps.port);
	removeHubRecord(deps.benchHome);
	return "stopped";
}

/** The index, running at this version or newer once this returns; or why not. Never throws. */
export async function ensureHub(
	deps: HubDeps,
): Promise<{ url: string } | { unavailable: string }> {
	const url = hubUrlOf(deps.port);
	try {
		const version = deps.version ?? GBENCH_VERSION;
		const ping = await hubPingAt(deps.port);
		if (ping && ping.home !== undefined && ping.home !== deps.benchHome)
			return {
				unavailable: `port ${deps.port} serves the index of ${ping.home}`,
			};
		const order = ping ? compareVersions(ping.version, version) : -1;
		const build = deps.build ?? process.env.GBENCH_BUILD;
		if (order > 0 || (order === 0 && sameBuild(build, ping?.build)))
			return { url };
		if (ping) await stopAt(deps.port);
		const holder = deps.listeningPid(deps.port);
		if (holder !== null)
			return {
				unavailable: `port ${deps.port} held by pid ${holder}`,
			};
		deps.spawn(deps.port);
		// a racing start: whichever hub listens first answers, the other exits on EADDRINUSE
		if (
			await until(
				async () => (await hubPingAt(deps.port)) !== null,
				START_LIMIT_MS,
			)
		)
			return { url };
		const late = deps.listeningPid(deps.port);
		return {
			unavailable:
				late === null
					? "it did not start"
					: `port ${deps.port} held by pid ${late}`,
		};
	} catch (error) {
		return {
			unavailable: error instanceof Error ? error.message : String(error),
		};
	}
}
