// A version's own Agent Server (node-replay#D3, #D7): installed once per lockfile (again when what it installs is gone), given the copied files, started detached on
// a free port at `localhost`, waited on until `/ok` answers, and stopped by its PID tree with the port confirmed free.
import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { connect, createServer } from "node:net";
import { isAbsolute, join, relative } from "node:path";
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
	FORBIDDEN_PORT,
	FREE_PORT_TRIES,
	INSTALLED_FOLDER_OF,
	LOCKFILE_NAMES,
	PORT_FREE_LIMIT_MS,
	READY_PROBE_LIMIT_MS,
} from "./consts";
import type { ProjectConfig } from "./project-config";
import { unlinkLinksIn } from "./version-git";
import { VersionRefused } from "./version-refused";

export interface ServeSetting {
	config: ProjectConfig;
	/** The main checkout, where the copied files come from. */
	repoRoot: string;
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

/** The versions being installed or started by this instance, and since when (ISO): the page's "starting". */
const startingSince = new Map<string, string>();

/** Each version's server as the page shows it, the original first: starting, up while its PID runs, else stopped. */
export function servingsOf(
	records: Pick<Records, "versions">,
): VersionServing[] {
	return records.versions
		.list()
		.sort((one, other) => Number(other.original) - Number(one.original))
		.map((version) => {
			const since = startingSince.get(version.name);
			const state: VersionServingState = since
				? "starting"
				: version.pid && processIsAlive(version.pid)
					? "ready"
					: "stopped";
			return {
				name: version.name,
				original: version.original,
				...(version.port && state !== "stopped" ? { port: version.port } : {}),
				state,
				...(since ? { since } : {}),
			};
		});
}

export async function serveVersion(
	records: Records,
	version: VersionRecord,
	setting: ServeSetting,
): Promise<Served> {
	const { port, pid } = version;
	if (port && pid && processIsAlive(pid) && (await answersOk(port)))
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
	try {
		return await startServed(records, version, setting);
	} finally {
		startingSince.delete(version.name);
	}
}

async function startServed(
	records: Records,
	version: VersionRecord,
	setting: ServeSetting,
): Promise<Served> {
	mkdirSync(setting.logsFolder, { recursive: true });
	const installed = await installOnce(records, version, setting);
	const copied = copyIn(version, setting);
	const startedMs = performance.now();
	const freePort = await freeListenPort();
	const log = join(setting.logsFolder, `${version.name}.log`);
	const started = spawnServed(
		setting.config.versions.serve.replaceAll("{port}", String(freePort)),
		version.worktree,
		log,
	);
	const serving = { port: freePort, pid: started.pid, copied, log };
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
	// AGENTS rule 6: a recorded PID ended only while it still runs the command started on that port
	if (pid && port && processIsAlive(pid) && isServerOf(pid, port))
		await endProcessTree(pid);
	if (port)
		await waitUntil(
			async () => !(await portAnswers(port)),
			PORT_FREE_LIMIT_MS,
			`port ${port} to be free after ${version.name} stopped`,
		);
	for (const path of version.copied) {
		// a copy holding a link is unlinked first: never followed
		unlinkLinksIn(join(version.worktree, path));
		rmSync(join(version.worktree, path), { recursive: true, force: true });
	}
	records.versions.serving(version.name, { copied: [] });
}

function isServerOf(pid: number, port: number): boolean {
	const line = commandLineOf(pid);
	return line?.includes(String(port)) ?? false;
}

async function installOnce(
	records: Records,
	version: VersionRecord,
	setting: ServeSetting,
): Promise<boolean> {
	const install = setting.config.versions.install;
	if (!install) return false;
	const lock = lockfileHash(version.worktree);
	const keyed = records.versions
		.list()
		.some(
			(each) =>
				each.worktree === version.worktree && each.installedLock === lock,
		);
	if (keyed && hasInstalledFolders(version.worktree)) return false;
	const log = join(setting.logsFolder, `${version.name}.install.log`);
	const started = spawnServed(install, version.worktree, log);
	const exitCode = await exitOf(started.child, setting.installLimitMs);
	if (exitCode === undefined) {
		await endProcessTree(started.pid);
		throw new VersionRefused(
			`${version.name}'s install (${install}) ran past ${setting.installLimitMs / 1000} s; its log: ${log}`,
			[`run ${install} in ${version.worktree}, then the same command again`],
		);
	}
	if (exitCode !== 0)
		throw new VersionRefused(
			`${version.name}'s install (${install}) exited ${exitCode}; its log: ${log}`,
			[`run ${install} in ${version.worktree}, then the same command again`],
		);
	records.versions.installed(version.name, lock);
	return true;
}

/** Whether what each of its lockfiles installs is there: a worktree re-created at the same path has none (FIX2). */
function hasInstalledFolders(worktree: string): boolean {
	return LOCKFILE_NAMES.every((name) => {
		const folder = INSTALLED_FOLDER_OF[name];
		return (
			!folder ||
			!existsSync(join(worktree, name)) ||
			existsSync(join(worktree, folder))
		);
	});
}

/** The worktree's lockfiles hashed together; the empty hash when it has none. */
function lockfileHash(worktree: string): string {
	const hash = createHash("sha256");
	for (const name of LOCKFILE_NAMES) {
		const path = join(worktree, name);
		if (existsSync(path)) hash.update(name).update(readFileSync(path));
	}
	return hash.digest("hex").slice(0, 16);
}

/**
 * The config's `copy` paths, from the main checkout into the worktree, byte for byte and never read here. A path the
 * worktree holds itself is left alone, and only what was copied is listed, so a stop deletes nothing of its own.
 */
function copyIn(version: VersionRecord, setting: ServeSetting): string[] {
	const copied: string[] = [];
	for (const path of setting.config.versions.copy ?? []) {
		const from = join(setting.repoRoot, path);
		const to = join(version.worktree, path);
		const inside = relative(version.worktree, to);
		if (inside.startsWith("..") || isAbsolute(inside))
			throw new VersionRefused(
				`versions.copy names ${path}, outside the worktree`,
				["fix gbench.json: copy paths are relative to the repository's root"],
			);
		if (!existsSync(from))
			throw new VersionRefused(
				`versions.copy names ${path}, which the main checkout ${setting.repoRoot} does not hold`,
				[`fix gbench.json, or put ${path} in ${setting.repoRoot}`],
			);
		const ours = version.copied.includes(path);
		if (existsSync(to) && !ours) continue;
		cpSync(from, to, { recursive: true, force: true });
		copied.push(path);
	}
	return copied;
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

/** A port any server takes, on IPv6 or IPv4 (node-replay#D3: they listen on ::1); never 2024. */
async function freeListenPort(): Promise<number> {
	for (let tries = 0; tries < FREE_PORT_TRIES; tries++) {
		const port = await new Promise<number>((resolve, reject) => {
			const server = createServer();
			server.once("error", reject);
			server.listen({ port: 0, host: "::" }, () => {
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
