// The hub (index slice #1242): one bookmarkable index at http://localhost:4174 (GBENCH_PORT) listing every project home
// on this machine, starting a stopped project's bench, relaying "purge older than" to each bench, deleting a dead home.
// Callers see `Hub`; the detached process runs `serveHub`.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ProjectsAnswer } from "@graph-bench/contracts";
import { systemProbe } from "../capture/capture-writers";
import { Instance, liveInstancePid, pingOf, spawnSelf } from "../instance";
import { askLine, gbenchLine } from "../lib/command-lines";
import { sizeWords } from "../lib/size-words";
import { GBENCH_VERSION } from "../lib/version";
import { Records } from "../records";
import {
	ensureHub,
	HUB_SERVE_VERB,
	type HubState,
	hubSkipped,
	hubState,
	startsHub,
	stopHub,
} from "./ensure-hub";
import { type ActionDeps, deleteHome } from "./hub-actions";
import {
	hubPort,
	readHubRecord,
	removeHubRecord,
	writeHubRecord,
} from "./hub-record";
import { serveHubPage } from "./hub-server";
import { listProjects, projectsFolder } from "./projects";

export { openUrlOf, placeUrlOf } from "./hub-record";
export { projectsText } from "./projects-text";
export type { HubState };
export { HUB_SERVE_VERB, hubSkipped, startsHub };

const HOME_CHECK_MS = 60_000;

const benchHome = () => Instance.home();

/** The real services: the instance's own ping, start and verb call. */
function realDeps(): ActionDeps {
	return {
		// a busy bench (alive on its port, not answering yet) runs: never listed stopped, never started twice
		answers: async (record) =>
			(await pingOf(record)) !== null || liveInstancePid(record) !== null,
		start: async (folder) =>
			(await Instance.startOrJoin(Instance.lastCheckoutOf(folder))).url,
		purge: (folder, olderThan) =>
			Instance.call(Instance.lastCheckoutOf(folder), "purge", {
				verb: "purge",
				args: [],
				flags: { "older-than": olderThan },
				// from no checkout: the index uses none
				folder: "",
			}),
	};
}

const hubDeps = () => ({
	benchHome: benchHome(),
	port: hubPort(),
	spawn: (port: number) => spawnSelf([HUB_SERVE_VERB, String(port)]),
	listeningPid: (port: number) => systemProbe.listeningPid(port),
});

/** The detached hub's body: listen on the index's port until stopped; a racing hub that lost the port exits. */
export function serveHub(port: number): void {
	const home = benchHome();
	let server: ReturnType<typeof serveHubPage>;
	const stopServing = () => {
		if (readHubRecord(home)?.pid === process.pid) removeHubRecord(home);
		server?.stop(true);
		process.exit(0);
	};
	try {
		server = serveHubPage({
			benchHome: home,
			port,
			deps: realDeps(),
			onStopAsked: stopServing,
		});
	} catch {
		// EADDRINUSE: another hub won the race, or another program holds the port
		process.exit(0);
	}
	// a home removed under it (a test's temporary home): nothing left to list
	setInterval(() => {
		if (!existsSync(home)) stopServing();
	}, HOME_CHECK_MS).unref?.();
	writeHubRecord(home, {
		port,
		pid: process.pid,
		version: GBENCH_VERSION,
		startedAt: new Date().toISOString(),
	});
}

/** The line that forgets a home whose folder is gone (V1-41): the person's ask when it holds records. */
function forgetLineOf(key: string): string {
	const home = join(projectsFolder(benchHome()), key);
	return !existsSync(home) || Records.holdsNothingAt(home)
		? gbenchLine("projects", "--forget", key)
		: askLine("projects", "--forget", key);
}

/** `gbench projects --forget <key>` (V1-41): the index's delete, from the CLI; a home holding records on the person's words. */
async function forgetHome(
	key: string,
	isOk: boolean,
): Promise<{ text: string } | { refused: string; next: string[] }> {
	const forgetLine = forgetLineOf(key);
	if (!isOk && forgetLine.endsWith("'<their words>'"))
		return {
			refused: `${key} holds records: forgetting its home deletes them, the person's to ask for`,
			next: [forgetLine],
		};
	const outcome = await deleteHome(benchHome(), key, realDeps());
	return "error" in outcome
		? { refused: `${key}: ${outcome.error}`, next: ["gbench projects"] }
		: { text: `forgot ${key}: ${sizeWords(outcome.bytesFreed)} freed` };
}

export const Hub = {
	/** Start or join the index; never throws, never fails a verb; CI and GBENCH_NO_HUB start none. */
	ensure: async (): Promise<
		{ url: string } | { unavailable: string } | null
	> => (hubSkipped() ? null : ensureHub(hubDeps())),
	/** What doctor reports: never starts it. */
	state: (): Promise<HubState> => hubState(hubDeps()),
	stop: () => stopHub(hubDeps()),
	/** `gbench projects`: the listing, read here, no hub or instance needed. */
	list: (): Promise<ProjectsAnswer> => listProjects(benchHome(), realDeps()),
	forgetLineOf,
	forgetHome,
};
