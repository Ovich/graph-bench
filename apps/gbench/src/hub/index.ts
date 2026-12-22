// The hub (index slice #1242): one bookmarkable index at http://localhost:4174 (GBENCH_PORT) listing every project home
// on this machine, starting a stopped project's bench, relaying "purge older than" to each bench, deleting a dead home.
// Callers see `Hub`; the detached process runs `serveHub`.
import { existsSync, mkdirSync } from "node:fs";
import { join, relative } from "node:path";
import type { ProjectsAnswer } from "@graph-bench/contracts";
import { systemProbe } from "../capture/capture-writers";
import {
	Instance,
	liveInstancePid,
	pingOf,
	projectFolderOf,
	spawnSelf,
} from "../instance";
import { folderHash } from "../lib/folder-hash";
import { GBENCH_VERSION } from "../lib/version";
import { Project } from "../project";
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
import type { ActionDeps } from "./hub-actions";
import {
	hubPort,
	hubUrlOf,
	openUrlOf,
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

/**
 * T68b: a new project of a repository whose servers all shared its root's home before (T68), told once by its first
 * reader where those records are and the index's link to them; its home made for that line, the root's kept as it is.
 */
function tellEarlierSharedHome(folder: string): void {
	const project = projectFolderOf(folder);
	const root = Project.sharedRootOf(project);
	if (!root || relative(root, project) === "") return;
	const homeOf = (each: string) =>
		join(projectsFolder(benchHome()), folderHash(each));
	const [home, shared] = [homeOf(project), homeOf(projectFolderOf(root))];
	if (existsSync(home) || !existsSync(join(shared, "records.sqlite"))) return;
	mkdirSync(home, { recursive: true });
	Records.sayOnce(
		home,
		`earlier records of this repository are in ${shared}: open ${openUrlOf(hubUrlOf(hubPort()), root)}`,
	);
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
	tellEarlierSharedHome,
};
