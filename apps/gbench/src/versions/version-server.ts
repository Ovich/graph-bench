// A version's Agent Server (node-replay#D3, #D7): the original's in a worktree of its own, any other's in the one worktree
// the bench switches to its commit first. A switch gives what a new folder would: nothing of the commit before is left, its
// packages neither, as one may have built itself from the code there, and the project's install runs again. Then given the
// copied files, started detached on a free port at `localhost`, waited on until `/ok` answers, and stopped by its PID tree
// with the port confirmed free.
// Every server this instance started is kept until stopped, so one superseded (its version re-pointed or restarted) is
// never left serving (GUI-3).
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { connect, createServer } from "node:net";
import { join } from "node:path";
import type {
	VersionServing,
	VersionServingState,
} from "@graph-bench/contracts";
import { waitUntil } from "../lib/bounded-wait";
import { spawnLogged } from "../lib/logged-command";
import { processIsAlive } from "../lib/process-alive";
import { commandLineOf, endProcessTree } from "../lib/process-tree";
import type { Records, VersionRecord } from "../records";
import {
	FORBIDDEN_PORT,
	FREE_PORT_TRIES,
	INSTALLED_FOLDER_OF,
	LOCKFILE_NAMES,
	PORT_FREE_LIMIT_MS,
	READY_PROBE_LIMIT_MS,
	SERVER_STATE_FOLDER,
	SWITCH_SAID_S,
} from "./consts";
import { type CopySource, copiedFilesOf, putFiles } from "./copied-files";
import { type ProjectConfig, serveCommandOf } from "./project-config";
import { placeCommit, removeUntracked, unlinkLinksIn } from "./version-git";
import { VersionRefused } from "./version-refused";

export interface ServeSetting {
	config: ProjectConfig;
	/** The checkout folder the copied files come from, and which. */
	source: CopySource;
	repoRoot: string;
	say(line: string): void;
	/** The project's folder relative to the repository's root, with `/`: where in a worktree it is installed and served. */
	inRepo: string;
	/** Where the install and server logs go. */
	logsFolder: string;
	installLimitMs: number;
	readyLimitMs: number;
}

export interface Served {
	url: string;
	port: number;
	pid: number;
	/** It was installed now (not already, at this lockfile). */
	installed: boolean;
	/** Its server was up already, and is reused. */
	reused: boolean;
	/** From the start to its first `/ok`; 0 when reused. */
	readyMs: number;
	/** The ready wait it was given: what is left of it after `readyMs` is the graphs' to load (SH-MJ1). */
	readyLimitMs: number;
}

const urlOf = (port: number) => `http://localhost:${port}`;

/** A server this instance started: its version's name and port, until it is stopped. */
export interface StartedServer {
	name: string;
	pid: number;
	port: number;
}

/** Every server this instance started and has not stopped, by PID: the current ones and any superseded (GUI-3). */
const startedHere = new Map<number, StartedServer>();

/** The versions being installed or started by this instance, and since when (ISO): the page's "starting". */
const startingSince = new Map<string, string>();

/** Moves each time a version starts or stops starting: no records write says so, the page's live feed reads it (GUI-13). */
let startingChanges = 0;

/** The mark of the versions' starting states, for the live feed: a change is something for the page to read again. */
export const startingMark = (): number => startingChanges;

/** Where a version's code runs: the original's own worktree, or the one every other version is put in, in its turn. */
const runFolderOf = (
	{ project }: Pick<Records, "project">,
	{ original, worktree }: Pick<VersionRecord, "original" | "worktree">,
): string =>
	original ? worktree : join(project.recordsFolder, "versions", "replayed");

/** Each version's server as the page shows it, the original first: starting, up while its PID runs, else stopped. */
export function servingsOf(
	records: Pick<Records, "versions">,
): VersionServing[] {
	return records.versions
		.list()
		.sort((one, other) => Number(other.original) - Number(one.original))
		.map((version) => {
			const since = startingSince.get(version.name);
			const state = servingStateOf(version, since);
			return {
				name: version.name,
				original: version.original,
				...(version.port && state !== "stopped" ? { port: version.port } : {}),
				state,
				...(since ? { since } : {}),
			};
		});
}

function servingStateOf(
	version: VersionRecord,
	since: string | undefined,
): VersionServingState {
	if (since) return "starting";
	return version.pid && processIsAlive(version.pid) ? "ready" : "stopped";
}

/** The version up with the caller's files: reused while it runs with them, else what runs in its worktree is stopped first. */
export async function serveVersion(
	records: Records,
	version: VersionRecord,
	setting: ServeSetting,
): Promise<Served> {
	const { port, pid } = version;
	const root = runFolderOf(records, version);
	const isAsGiven = () =>
		copiedFilesOf(root, setting.source, setting.inRepo).every(
			(each) => !each.isOurs || each.state === "same",
		);
	if (
		port &&
		pid &&
		processIsAlive(pid) &&
		(await answersOk(port)) &&
		isAsGiven()
	)
		return {
			url: urlOf(port),
			port,
			pid,
			installed: false,
			reused: true,
			readyMs: 0,
			readyLimitMs: setting.readyLimitMs,
		};
	startingSince.set(version.name, new Date().toISOString());
	startingChanges += 1;
	mkdirSync(setting.logsFolder, { recursive: true });
	try {
		for (const each of records.versions.list())
			if (
				runFolderOf(records, each) === root &&
				(each.pid !== undefined || each.copied.length)
			)
				await stopVersion(records, each);
		const switchedMs = performance.now();
		const isReady = await placed(records, version, root, setting);
		const installed = !isReady && (await install(version.name, root, setting));
		records.meta.set(readyKey(root), version.commit);
		const tookS = Math.round((performance.now() - switchedMs) / 1000);
		if (tookS > SWITCH_SAID_S)
			setting.say(`${version.name}: its code and its install took ${tookS} s`);
		return {
			...(await startServed(records, version, root, setting)),
			installed,
		};
	} finally {
		startingSince.delete(version.name);
		startingChanges += 1;
	}
}

/** The commit a worktree was last made ready for, its install done, kept by the worktree's path. */
const readyKey = (root: string) => `ready:${root}`;

/** The version's commit in the worktree; whether it was ready there before. One cut off in the middle is made anew. */
async function placed(
	records: Records,
	{ commit }: VersionRecord,
	root: string,
	{ repoRoot, inRepo }: ServeSetting,
): Promise<boolean> {
	const key = readyKey(root);
	const isReady =
		records.meta.get(key) === commit &&
		existsSync(root) &&
		hasInstalledFolders(levelsOf(root, inRepo));
	if (!isReady) records.meta.set(key, "");
	await placeCommit(repoRoot, root, commit);
	if (!isReady) removeUntracked(root);
	return isReady;
}

async function startServed(
	records: Records,
	version: VersionRecord,
	root: string,
	setting: ServeSetting,
): Promise<Omit<Served, "installed">> {
	const folder = join(root, setting.inRepo);
	// no version starts on the threads and the store another one's runs left
	rmSync(join(folder, SERVER_STATE_FOLDER), {
		recursive: true,
		force: true,
		maxRetries: 10,
	});
	const files = copiedFilesOf(root, setting.source, setting.inRepo);
	for (const { path } of files.filter(
		({ isOurs, state }) => !isOurs && state === "different",
	))
		setting.say(
			`${version.name} is served with the ${path} its commit holds, not this checkout's`,
		);
	const copied = putFiles(root, files, (put) =>
		records.versions.serving(version.name, { copied: put }),
	);
	const serveCommand = serveCommandOf(setting.config, folder);
	const startedMs = performance.now();
	const freePort = await freeListenPort();
	const log = join(setting.logsFolder, `${version.name}.log`);
	const started = spawnServed(
		serveCommand.replaceAll("{port}", String(freePort)),
		folder,
		log,
	);
	const serving = { port: freePort, pid: started.pid, copied, log };
	startedHere.set(started.pid, {
		name: version.name,
		pid: started.pid,
		port: freePort,
	});
	records.versions.serving(version.name, serving);
	try {
		await waitUntil(
			async () => {
				if (!processIsAlive(started.pid))
					throw new Error(`its server ended before it answered`);
				return answersOk(freePort);
			},
			setting.readyLimitMs,
			`${version.name}'s server on ${urlOf(freePort)}/ok`,
			250,
		);
	} catch (error) {
		await stopVersion(records, { ...version, ...serving });
		throw new VersionRefused(
			`${version.name} not ready: ${(error as Error).message}; its log: ${log}`,
			[],
		);
	}
	return {
		url: urlOf(freePort),
		port: freePort,
		pid: started.pid,
		reused: false,
		readyMs: Math.round(performance.now() - startedMs),
		readyLimitMs: setting.readyLimitMs,
	};
}

/** Its server ended by its PID tree, only when that PID still runs its command; the port confirmed free; the copies deleted. */
export async function stopVersion(
	records: Records,
	version: VersionRecord,
): Promise<void> {
	const { pid, port } = version;
	if (pid && port) await endServer({ name: version.name, pid, port });
	else if (port) await waitPortFree(port, version.name);
	const root = runFolderOf(records, version);
	for (const path of version.copied) {
		// a copy holding a link is unlinked first: never followed
		unlinkLinksIn(join(root, path));
		rmSync(join(root, path), { recursive: true, force: true });
	}
	records.versions.serving(version.name, { copied: [] });
}

/**
 * The servers this instance started that no version records any more (GUI-3: a version re-pointed or restarted while its
 * old server ran), each ended by its PID tree, its port confirmed free.
 */
export async function stopSuperseded(
	records: Pick<Records, "versions">,
): Promise<StartedServer[]> {
	const current = new Set(
		records.versions.list().flatMap((each) => (each.pid ? [each.pid] : [])),
	);
	const superseded = [...startedHere.values()].filter(
		(each) => !current.has(each.pid),
	);
	for (const server of superseded) await endServer(server);
	return superseded;
}

/** The server ended by its PID tree, only while that PID still runs the command started on its port; the port then free. */
async function endServer(server: StartedServer): Promise<void> {
	const { pid, port } = server;
	// AGENTS rule 6: a recorded PID ended only while it still runs the command started on that port
	if (processIsAlive(pid) && isServerOf(pid, port)) await endProcessTree(pid);
	startedHere.delete(pid);
	await waitPortFree(port, server.name);
}

function waitPortFree(port: number, name: string): Promise<void> {
	return waitUntil(
		async () => !(await portAnswers(port)),
		PORT_FREE_LIMIT_MS,
		`port ${port} to be free after ${name} stopped`,
	);
}

function isServerOf(pid: number, port: number): boolean {
	const line = commandLineOf(pid);
	return line?.includes(String(port)) ?? false;
}

/** The project's install run; false where it names none. */
async function install(
	name: string,
	root: string,
	{ config, inRepo, logsFolder, installLimitMs }: ServeSetting,
): Promise<boolean> {
	const command = config.versions.install;
	if (!command) return false;
	const folder = join(root, inRepo);
	const log = join(logsFolder, `${name}.install.log`);
	const started = spawnServed(command, folder, log);
	const exitCode = await exitOf(started.child, installLimitMs);
	if (exitCode === undefined) {
		await endProcessTree(started.pid);
		throw new VersionRefused(
			`${name}'s install (${command}) ran past ${installLimitMs / 1000} s; its log: ${log}`,
			[`run ${command} in ${folder}, then the same command again`],
		);
	}
	if (exitCode !== 0)
		throw new VersionRefused(
			`${name}'s install (${command}) exited ${exitCode}; its log: ${log}`,
			[`run ${command} in ${folder}, then the same command again`],
		);
	return true;
}

/** The project's folder, then each one above it to the worktree's root: a workspace's lockfile is there. */
const levelsOf = (root: string, inRepo: string): string[] => {
	const parts = inRepo.split("/").filter(Boolean);
	return [...parts, ""].map((_, up) =>
		join(root, ...parts.slice(0, parts.length - up)),
	);
};

/** Whether what the nearest lockfile installs is there: a worktree made again at the same path has none (FIX2). */
function hasInstalledFolders(levels: readonly string[]): boolean {
	const locksIn = (folder: string) =>
		LOCKFILE_NAMES.filter((name) => existsSync(join(folder, name)));
	const nearest = levels.find((folder) => locksIn(folder).length);
	return (
		!nearest ||
		locksIn(nearest).every((name) => {
			const installed = INSTALLED_FOLDER_OF[name];
			return !installed || existsSync(join(nearest, installed));
		})
	);
}

/** A command of the person's config, in the worktree, detached, its output to `log`; its PID. */
function spawnServed(command: string, cwd: string, log: string) {
	try {
		return spawnLogged(command, cwd, log, serverEnvironment());
	} catch (error) {
		throw new VersionRefused((error as Error).message, []);
	}
}

/** The instance's environment less the bench's own key (AGENTS rule 7): the version's server reads its own `.env`. */
function serverEnvironment(): NodeJS.ProcessEnv {
	return Object.fromEntries(
		Object.entries(process.env).filter(
			([name]) => !name.startsWith("GBENCH_ANTHROPIC_"),
		),
	);
}

/** Its exit code, or undefined past `limitMs`. */
function exitOf(
	child: ChildProcess,
	limitMs: number,
): Promise<number | undefined> {
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve(undefined), limitMs);
		child.once("exit", (code) => {
			clearTimeout(timer);
			resolve(code ?? 1);
		});
		child.once("error", () => {
			clearTimeout(timer);
			resolve(1);
		});
	});
}

async function answersOk(port: number): Promise<boolean> {
	try {
		const response = await fetch(`${urlOf(port)}/ok`, {
			signal: AbortSignal.timeout(READY_PROBE_LIMIT_MS),
		});
		return response.ok;
	} catch {
		return false;
	}
}

/**
 * A port a version's server takes at localhost (node-replay#D3: they listen on ::1), probed on loopback only, never every
 * interface (FIX11: a probe on all of them makes Windows ask for public access); never 2024.
 */
async function freeListenPort(): Promise<number> {
	for (let tries = 0; tries < FREE_PORT_TRIES; tries++) {
		const port = await new Promise<number>((resolve, reject) => {
			const server = createServer();
			server.once("error", reject);
			server.listen({ port: 0, host: "::1" }, () => {
				const address = server.address();
				const taken = typeof address === "object" && address ? address.port : 0;
				server.close(() => resolve(taken));
			});
		});
		if (port !== FORBIDDEN_PORT && !(await portAnswers(port))) return port;
	}
	throw new VersionRefused(`no free port after ${FREE_PORT_TRIES} tries`, []);
}

/** Whether anything accepts a connection on the port, on ::1 or 127.0.0.1. */
async function portAnswers(port: number): Promise<boolean> {
	const accepts = (host: string) =>
		new Promise<boolean>((resolve) => {
			const socket = connect({ port, host });
			const done = (answered: boolean) => {
				socket.destroy();
				resolve(answered);
			};
			socket.setTimeout(READY_PROBE_LIMIT_MS, () => done(false));
			socket.once("connect", () => done(true));
			socket.once("error", () => done(false));
		});
	const [six, four] = await Promise.all([accepts("::1"), accepts("127.0.0.1")]);
	return six || four;
}
