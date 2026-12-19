// A version's own Agent Server (node-replay#D3, #D7): installed once per lockfile (again when what it installs is gone), given the copied files, started detached on
// a free port at `localhost`, waited on until `/ok` answers, and stopped by its PID tree with the port confirmed free.
// Every server this instance started is kept until stopped, so one superseded (its version re-pointed or restarted) is
// never left serving (GUI-3).
import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { connect, createServer } from "node:net";
import { join } from "node:path";
import type {
	VersionServing,
	VersionServingState,
} from "@graph-bench/contracts";
import { waitUntil } from "../lib/bounded-wait";
import { gbenchLine } from "../lib/command-lines";
import { spawnLogged } from "../lib/logged-command";
import { processIsAlive } from "../lib/process-alive";
import { commandLineOf, endProcessTree } from "../lib/process-tree";
import type { Records, VersionRecord } from "../records";
import {
	BUSY_LIMIT_MS,
	BUSY_PAUSE_MS,
	FORBIDDEN_PORT,
	FREE_PORT_TRIES,
	INSTALLED_FOLDER_OF,
	LOCKFILE_NAMES,
	PORT_FREE_LIMIT_MS,
	READY_PROBE_LIMIT_MS,
} from "./consts";
import { type CopySource, copiedFilesOf, putFiles } from "./copied-files";
import { type ProjectConfig, serveCommandOf } from "./project-config";
import { unlinkLinksIn } from "./version-git";
import { VersionRefused } from "./version-refused";

export interface ServeSetting {
	config: ProjectConfig;
	/** The checkout folder the copied files come from, and which. */
	source: CopySource;
	/** The project's folder in the caller's checkout: who is named while it replays on the version. */
	folder: string;
	/** The caller replays on it: its files stay until `release`. */
	holds: boolean;
	say(line: string): void;
	/** That folder relative to the repository's root, with `/`: where in a version's worktree it is installed and served. */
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
	/** The caller's replay on it ended; nothing to do for a serve that holds nothing. */
	release(): void;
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

/** Its worktree is gone from disk: it cannot be served, and is never offered by default (node-replay FIX5). */
export const isWorktreeGone = (version: Pick<VersionRecord, "worktree">) =>
	!existsSync(version.worktree);

/** Each version's server as the page shows it, the original first: starting, up while its PID runs, missing, else stopped. */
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
	if (version.pid && processIsAlive(version.pid)) return "ready";
	return isWorktreeGone(version) ? "missing" : "stopped";
}

/** The checkouts replaying on each version now, one entry a replay. */
const replaying = new Map<string, string[]>();
/** Each version's serve under way: two checkouts never start, or re-copy, the same one at once. */
const underWay = new Map<string, Promise<unknown>>();

/**
 * The version up with the caller's files: one that runs with others is given them and started again, never while another
 * checkout replays on it. Waited for, then refused by that checkout's name.
 */
export async function serveVersion(
	records: Records,
	{ name }: VersionRecord,
	setting: ServeSetting,
): Promise<Served> {
	const deadline = performance.now() + BUSY_LIMIT_MS;
	for (;;) {
		const before = underWay.get(name) ?? Promise.resolve();
		const serving = before.then(() =>
			servedUnlessBusy(
				records,
				records.versions.get(name) as VersionRecord,
				setting,
			),
		);
		underWay.set(
			name,
			serving.catch(() => undefined),
		);
		const served = await serving;
		if (!Array.isArray(served)) return served;
		if (performance.now() > deadline)
			throw new VersionRefused(
				`${name} runs with other files than this checkout's, and ${served.join(", ")} is replaying on it: not started again, nothing cut`,
				["gbench version list"],
			);
		await Bun.sleep(BUSY_PAUSE_MS);
	}
}

/** The checkouts that keep it as it is, or it served. */
async function servedUnlessBusy(
	records: Records,
	version: VersionRecord,
	setting: ServeSetting,
): Promise<Served | string[]> {
	const files = copiedFilesOf(version, setting.source, setting.inRepo);
	const others = [...new Set(replaying.get(version.name))].filter(
		(folder) => folder !== setting.folder,
	);
	const isStale = files.some((each) => each.isOurs && each.state !== "same");
	if (isStale && others.length) return others;
	for (const { path, isOurs } of files.filter(
		(each) => each.state === "different",
	))
		setting.say(
			isOurs
				? `${version.name}'s ${path} was not this checkout's: replaced`
				: `${version.name} is served with its own ${path}, not the one other versions are given`,
		);
	const served = await serveWithFiles(records, version, setting, isStale);
	if (!setting.holds) return { ...served, release: () => undefined };
	replaying.set(version.name, [
		...(replaying.get(version.name) ?? []),
		setting.folder,
	]);
	return { ...served, release: once(() => released(version.name, setting)) };
}

const once = (act: () => void) => {
	let isDone = false;
	return () => {
		if (!isDone) act();
		isDone = true;
	};
};

function released(name: string, { folder }: ServeSetting): void {
	const left = [...(replaying.get(name) ?? [])];
	left.splice(left.indexOf(folder), 1);
	replaying.set(name, left);
}

async function serveWithFiles(
	records: Records,
	version: VersionRecord,
	setting: ServeSetting,
	isStale: boolean,
): Promise<Omit<Served, "release">> {
	const { port, pid } = version;
	if (!isStale && port && pid && processIsAlive(pid) && (await answersOk(port)))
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
	try {
		// GUI-3: a recorded server that runs and no longer answers is stopped before another takes its place
		if (pid && processIsAlive(pid)) await stopVersion(records, version);
		return await startServed(records, version, setting);
	} finally {
		startingSince.delete(version.name);
		startingChanges += 1;
	}
}

async function startServed(
	records: Records,
	version: VersionRecord,
	setting: ServeSetting,
): Promise<Omit<Served, "release">> {
	mkdirSync(setting.logsFolder, { recursive: true });
	const folder = join(version.worktree, setting.inRepo);
	const installed = await installOnce(records, version, folder, setting);
	// read again: a stop on the way here took its files
	const copied = putFiles(
		version,
		copiedFilesOf(version, setting.source, setting.inRepo),
		(put) => records.versions.serving(version.name, { copied: put }),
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
			[
				gbenchLine(
					"version",
					"add",
					version.name,
					"--worktree",
					version.worktree,
					"--for",
					String(Math.round((setting.readyLimitMs * 2) / 1000)),
				),
			],
		);
	}
	return {
		url: urlOf(freePort),
		port: freePort,
		pid: started.pid,
		installed,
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
	for (const path of version.copied) {
		// a copy holding a link is unlinked first: never followed
		unlinkLinksIn(join(version.worktree, path));
		rmSync(join(version.worktree, path), { recursive: true, force: true });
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

async function installOnce(
	records: Records,
	version: VersionRecord,
	folder: string,
	setting: ServeSetting,
): Promise<boolean> {
	const install = setting.config.versions.install;
	if (!install) return false;
	const lock = lockfileHash(folder);
	const keyed = records.versions
		.list()
		.some(
			(each) =>
				each.worktree === version.worktree && each.installedLock === lock,
		);
	if (keyed && hasInstalledFolders(folder)) return false;
	const log = join(setting.logsFolder, `${version.name}.install.log`);
	const started = spawnServed(install, folder, log);
	const exitCode = await exitOf(started.child, setting.installLimitMs);
	if (exitCode === undefined) {
		await endProcessTree(started.pid);
		throw new VersionRefused(
			`${version.name}'s install (${install}) ran past ${setting.installLimitMs / 1000} s; its log: ${log}`,
			[`run ${install} in ${folder}, then the same command again`],
		);
	}
	if (exitCode !== 0)
		throw new VersionRefused(
			`${version.name}'s install (${install}) exited ${exitCode}; its log: ${log}`,
			[`run ${install} in ${folder}, then the same command again`],
		);
	records.versions.installed(version.name, lock);
	return true;
}

/** Whether what each of its lockfiles installs is there: a worktree re-created at the same path has none (FIX2). */
function hasInstalledFolders(folder: string): boolean {
	return LOCKFILE_NAMES.every((name) => {
		const installedFolder = INSTALLED_FOLDER_OF[name];
		return (
			!installedFolder ||
			!existsSync(join(folder, name)) ||
			existsSync(join(folder, installedFolder))
		);
	});
}

/** The version folder's lockfiles hashed together; the empty hash when it has none. */
function lockfileHash(folder: string): string {
	const hash = createHash("sha256");
	for (const name of LOCKFILE_NAMES) {
		const path = join(folder, name);
		if (existsSync(path)) hash.update(name).update(readFileSync(path));
	}
	return hash.digest("hex").slice(0, 16);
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
	throw new VersionRefused(`no free port after ${FREE_PORT_TRIES} tries`, [
		"gbench version stop --all",
	]);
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
