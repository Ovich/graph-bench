// A version's Agent Server (node-replay#D3, #D7): the original's in a worktree of its own, any other's in the one worktree
// the bench switches to its commit first. A switch gives what a new folder would: nothing of the commit before is left, its
// packages neither, as one may have built itself from the code there, and its install runs again. Then given the
// copied files, started detached on a free port at `localhost`, waited on until `/ok` answers, and stopped by its PID tree
// with the port confirmed free.
// Every server this instance started is kept until stopped, so one superseded (its version re-pointed or restarted) is
// never left serving (GUI-3). Every one loads the store hook, whatever `capture on` says (store-capture §5): its lines go
// to the version's own capture folder, and a replay's store is seeded from the bench's seed files.
import type { ChildProcess } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { connect, createServer } from "node:net";
import { basename, join } from "node:path";
import type { ReplaySeedFile } from "@graph-bench/contracts";
import { waitUntil } from "../lib/bounded-wait";
import { oneLine } from "../lib/command-lines";
import { forgetLangGraphConfigsBelow } from "../lib/langgraph-configs";
import { spawnLogged } from "../lib/logged-command";
import { processIsAlive } from "../lib/process-alive";
import { isSameProcess, processTable } from "../lib/process-table";
import { endProcessTree, treeStopLine } from "../lib/process-tree";
import { Records, type VersionRecord } from "../records";
import {
	FORBIDDEN_PORT,
	FREE_PORT_TRIES,
	PORT_FREE_LIMIT_MS,
	READY_PROBE_LIMIT_MS,
	SERVER_STATE_FOLDER,
	STORE_SEEDS_FOLDER,
	SWITCH_SAID_S,
	VERSIONS_CAPTURE_FOLDER,
} from "./consts";
import { type CopySource, copiedFilesOf, putFiles } from "./copied-files";
import { dataVersionAt } from "./data-version";
import { installText, packagesOnDisk } from "./packages";
import {
	type GbenchJson,
	hookSettingsOf,
	serveCommandOf,
	servedEnvFileOf,
	writeHookSettings,
} from "./project-config";
import {
	installServes,
	placeCommit,
	removeUntracked,
	unlinkLinksIn,
} from "./version-git";
import { VersionRefused, VersionServerEnded } from "./version-refused";

export interface ServeSetting {
	config: GbenchJson;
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
	hook: VersionHook;
}

/** The store hook a version server loads (store-capture §5), as capture gives it. */
export interface VersionHook {
	/** The Node hook's file. */
	nodeFile: string;
	/** `NODE_OPTIONS` for a server whose env file holds `envText`: its own, its loaders found from `loadersFrom` (its
	 * langgraph.json folder), with the hook's `--import`. Throws for a loader not found there. */
	nodeOptionsFor(envText: string | undefined, loadersFrom: string): string;
	/** Why a server in `folder` can't load it (replays would read an empty store); none where it can. */
	refusalIn(folder: string): string | undefined;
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
	/** Its server's log. */
	log?: string;
}

const urlOf = (port: number) => `http://localhost:${port}`;

/** Where a version server's hook writes (`capture/versions/<version>/`), its own `hook.json` beside its lines. */
export const versionCaptureFolderOf = (
	{ project }: Pick<Records, "project">,
	name: string,
): string => join(project.captureFolder, VERSIONS_CAPTURE_FOLDER, name);

/** Where a replay's seed file is written, `<id>.json`, for the hook's private store (`GBENCH_STORE_SEEDS`). */
export const storeSeedsFolderOf = ({ project }: Pick<Records, "project">) =>
	join(project.recordsFolder, STORE_SEEDS_FOLDER);

const seedFileOf = (records: Pick<Records, "project">, replay: string) =>
	join(storeSeedsFolderOf(records), `${encodeURIComponent(replay)}.json`);

/** T59a: a replay's seed file, removed once its replay is over. */
export const dropSeedFile = (
	records: Pick<Records, "project">,
	replay: string,
): void => rmSync(seedFileOf(records, replay), { force: true });

/** T59a: the seed files written before `before` of no replay a prefix of `kept` names (an unfinished experiment's),
 * left by a replay cut off before it was over; the bytes they held. */
export function dropOldSeeds(
	records: Pick<Records, "project">,
	before: number,
	kept: readonly string[],
): number {
	const folder = storeSeedsFolderOf(records);
	let freed = 0;
	for (const name of existsSync(folder) ? readdirSync(folder) : []) {
		const path = join(folder, name);
		const replay = decodeURIComponent(name.replace(/\.json$/, ""));
		const { mtimeMs, size } = statSync(path);
		if (mtimeMs > before || kept.some((each) => replay.startsWith(each)))
			continue;
		rmSync(path, { force: true });
		freed += size;
	}
	return freed;
}

/** `<records>/store-seeds/<replay id, URI-encoded>.json`: what the replay's private store starts with. */
export function writeSeedFile(
	records: Pick<Records, "project">,
	replay: string,
	seed: ReplaySeedFile,
): void {
	mkdirSync(storeSeedsFolderOf(records), { recursive: true });
	writeFileSync(seedFileOf(records, replay), JSON.stringify(seed));
}

/** What a worktree's server was started with: its PID and the hook it loads; reused only with the same. */
const hookKey = (root: string) => `hooked:${root}`;
const hookedWith = (pid: number, { nodeFile }: VersionHook) =>
	`${pid} ${nodeFile}`;

/** A worktree's server as started: its PID and when, epoch ms; what tells it from a later program given that PID. */
const startedKey = (root: string) => `started:${root}`;

/** A server recorded with no start time (an older gbench's) whose stop line was said, by its PID: said once (T114). */
const olderSaidKey = (root: string) => `older-said:${root}`;

/** A server this instance started: its version's name and port, and when it started, until it is stopped. */
export interface StartedServer {
	name: string;
	pid: number;
	port: number;
	/** Epoch ms, taken once it was spawned; none for a server recorded before it was kept. */
	since?: number;
	/** The records folder of the project it serves: an instance stopping ends its own project's alone. */
	project?: string;
}

/** Every server this instance started and has not stopped, by PID: the current ones and any superseded (GUI-3). */
const startedHere = new Map<number, StartedServer>();

/** The projects whose instance was asked to stop (IS-1): no server or install starts for them again. */
const stoppingProjects = new Set<string>();

/** Refused once the project's instance is stopping: a line's check restarting a server would outlive the instance. */
function refuseWhenStopping(records: Records, name: string): void {
	if (stoppingProjects.has(records.project.recordsFolder))
		throw new VersionRefused(
			`the bench is stopping: ${name}'s server is not started`,
			[],
		);
}

/**
 * IS-1: the instance asked to stop starts no server for its project again, and every one it started that still runs is
 * ended by its PID tree at once, before anything waits on a port; the PIDs ended.
 */
export async function endServersForInstanceStop(
	records: Records,
): Promise<number[]> {
	const project = records.project.recordsFolder;
	stoppingProjects.add(project);
	const own = [...startedHere.values()].filter(
		(each) => each.project === project && each.since !== undefined,
	);
	const startTimes = new Map(
		processTable(own.map((each) => each.pid)).map((row) => [
			row.pid,
			row.startedMs,
		]),
	);
	// AGENTS rule 6: a PID ended only while the system says it is still the process started then
	const running = own.filter(
		({ pid, since }) =>
			processIsAlive(pid) && isSameProcess(pid, since as number, startTimes),
	);
	await Promise.all(running.map(({ pid }) => endProcessTree(pid)));
	return running.map(({ pid }) => pid);
}

/** Where a version's code runs: the original's own worktree, or the one every other version is put in, in its turn. */
export const runFolderOf = (
	{ project }: Pick<Records, "project">,
	{ original, worktree }: Pick<VersionRecord, "original" | "worktree">,
): string =>
	original ? worktree : join(project.recordsFolder, "versions", "replayed");

/** The version up with the caller's files: reused while it runs with them, else what runs in its worktree is stopped first. */
export async function serveVersion(
	records: Records,
	version: VersionRecord,
	setting: ServeSetting,
): Promise<Served> {
	const { port, pid } = version;
	const root = runFolderOf(records, version);
	records.meta.set(usedKey(root), new Date().toISOString());
	const isAsGiven = () =>
		copiedFilesOf(root, setting.source, setting.inRepo).every(
			(each) => !each.isOurs || each.state === "same",
		) && records.meta.get(hookKey(root)) === hookedWith(pid ?? 0, setting.hook);
	// C3-3: a server of its own still running as given is busy when slow to answer `/ok`, never gone: waited on, not
	// started again (a restart only loads its graphs and schemas anew)
	const isOwnAsGiven = Boolean(
		port && pid && processIsAlive(pid) && isAsGiven(),
	);
	const isServing =
		isOwnAsGiven &&
		(await answersOkWithin(port as number, setting.readyLimitMs));
	if (isOwnAsGiven && !isServing)
		setting.say(
			`${version.name}: its server started again, it did not answer ${urlOf(port as number)}/ok`,
		);
	if (port && pid && isServing)
		return {
			url: urlOf(port),
			port,
			pid,
			installed: false,
			reused: true,
			readyMs: 0,
			readyLimitMs: setting.readyLimitMs,
			...(version.log ? { log: version.log } : {}),
		};
	// a server up and answering, started again: say which of its files changed since, the cause of its new port
	if (port && pid && processIsAlive(pid))
		for (const { path } of copiedFilesOf(
			root,
			setting.source,
			setting.inRepo,
		).filter((each) => each.isOurs && each.state !== "same"))
			setting.say(
				`${version.name}: its server started again, its ${path} changed since it started`,
			);
	mkdirSync(setting.logsFolder, { recursive: true });
	for (const each of records.versions.list())
		if (
			runFolderOf(records, each) === root &&
			(each.pid !== undefined || each.copied.length)
		)
			await stopVersion(records, each);
	const switchedMs = performance.now();
	refuseWhenStopping(records, version.name);
	const isReady = await placed(records, version, root, setting);
	refuseWhenStopping(records, version.name);
	const installed = !isReady && (await install(version, root, setting));
	records.meta.set(readyKey(root), version.commit);
	const tookS = Math.round((performance.now() - switchedMs) / 1000);
	if (tookS > SWITCH_SAID_S)
		setting.say(`${version.name}: its code and its install took ${tookS} s`);
	return {
		...(await startServed(records, version, root, setting)),
		installed,
	};
}

/** T59a: when a worktree last served a version, kept by its path: one unused for long is dropped at a start. */
const usedKey = (root: string) => `used:${root}`;

/** When the worktree at `root` last served a version; undefined when no serve said it. */
export const lastServedOf = (
	records: Records,
	root: string,
): number | undefined => {
	const at = Date.parse(records.meta.get(usedKey(root)) ?? "");
	return Number.isNaN(at) ? undefined : at;
};

/** The commit a worktree was last made ready for, its install done, kept by the worktree's path. */
const readyKey = (root: string) => `ready:${root}`;

/** The version's commit in the worktree; whether it was ready there before. One cut off in the middle is made anew. */
async function placed(
	records: Records,
	{ commit }: VersionRecord,
	root: string,
	{ repoRoot, inRepo, config }: ServeSetting,
): Promise<boolean> {
	const key = readyKey(root);
	const done = records.meta.get(key);
	const install = packagesOnDisk(config, root, inRepo).install;
	const leaves = install?.leaves ?? [];
	const isInstalled =
		Boolean(done) &&
		existsSync(root) &&
		leaves.every((each) => existsSync(join(root, each)));
	// T19 (option B): a lockfile's install made for another commit serves this one when nothing it reads changed
	const isKept =
		isInstalled &&
		done !== commit &&
		install?.from !== "gbench.json" &&
		installServes(repoRoot, done as string, commit);
	const isReady = isInstalled && done === commit;
	if (!isReady) records.meta.set(key, "");
	await placeCommit(repoRoot, root, commit);
	forgetLangGraphConfigsBelow(root);
	if (!isReady)
		removeUntracked(root, isKept ? leaves.map((leaf) => basename(leaf)) : []);
	return isReady || isKept;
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
	// T40: a listed file the copy lacks refuses the version, never a server started without it
	const lacked = (setting.config.versions.copy ?? []).find(
		(path) => !existsSync(join(folder, path)),
	);
	let environment: NodeJS.ProcessEnv;
	try {
		if (lacked)
			throw new VersionRefused(
				`${version.name} not ready: ${lacked} (versions.copy) not found in ${setting.source.from}`,
				[],
			);
		environment = hookedEnvironment(records, version, folder, setting);
	} catch (error) {
		await stopVersion(records, { ...version, copied });
		throw error;
	}
	const serveCommand = serveCommandOf(setting.config, folder);
	const startedMs = performance.now();
	const freePort = await freeListenPort();
	refuseWhenStopping(records, version.name);
	const log = join(setting.logsFolder, `${logNameOf(version)}.log`);
	const started = spawnServed(
		serveCommand.replaceAll("{port}", String(freePort)),
		folder,
		log,
		environment,
	);
	records.meta.set(hookKey(root), hookedWith(started.pid, setting.hook));
	const since = Date.now();
	records.meta.set(startedKey(root), `${started.pid} ${since}`);
	const serving = { port: freePort, pid: started.pid, copied, log };
	startedHere.set(started.pid, {
		name: version.name,
		pid: started.pid,
		port: freePort,
		since,
		project: records.project.recordsFolder,
	});
	records.versions.serving(version.name, serving);
	try {
		const missing = missingModuleIn(log);
		await waitUntil(
			async () => {
				if (await answersOk(freePort)) return true;
				const isOver = !processIsAlive(started.pid);
				const module = missing(isOver);
				if (module) throw new ModuleMissing(module);
				if (isOver) throw new ServerEnded(lastLineOf(log));
				return false;
			},
			setting.readyLimitMs,
			`${version.name}'s server on ${urlOf(freePort)}/ok`,
			250,
		);
	} catch (error) {
		await stopVersion(records, { ...version, ...serving });
		if (error instanceof ServerEnded)
			throw new VersionServerEnded(
				`${version.name} not ready: ${error.message}; its log: ${log}`,
			);
		throw new VersionRefused(
			`${version.name} not ready: ${(error as Error).message}; its log: ${log}`,
			error instanceof ModuleMissing ? [INSTALL_HINT] : [],
		);
	}
	return {
		url: urlOf(freePort),
		port: freePort,
		pid: started.pid,
		reused: false,
		readyMs: Math.round(performance.now() - startedMs),
		readyLimitMs: setting.readyLimitMs,
		log,
	};
}

class ModuleMissing extends Error {}

const MODULE_MISSING =
	/^.*(?:ModuleNotFoundError: |Cannot find (?:module|package) ['"]|No module named ['"]).*$/m;
/** A server that says so and nothing more for so long is not coming: one that only notes it goes on starting. */
const SILENT_AFTER_MS = 3_000;

/** The line in which a starting server says a module is missing, once it is over or has said nothing since for a while. */
/**
 * V7-2: a version's logs are named as every experiment reads it, the original `original`, any other its short commit:
 * never its kept name, which an experiment shows as its own v<n> or, only looked at, as that commit.
 */
export const logNameOf = ({
	name,
	commit,
	original,
}: Pick<VersionRecord, "name" | "commit" | "original">) =>
	original ? name : commit.slice(0, 7);

/** V7-4: its server ended before it answered, with the last line its log holds, the error it ended on. */
class ServerEnded extends Error {
	constructor(lastLine: string | undefined) {
		super(
			`its server ended before it answered${lastLine ? `: ${lastLine}` : ""}`,
		);
	}
}

/** Node's sign-off after an uncaught error, never the error itself. */
const RUNTIME_SIGN_OFF = /^Node\.js v\d/;
const ERROR_LINE = /\b\w*Error\b:|^error\b/i;

/** The error a log ends on: its last line naming an error, else its last line; one line, cut short; none, an empty or missing log. */
function lastLineOf(log: string): string | undefined {
	if (!existsSync(log)) return undefined;
	const lines = readFileSync(log, "utf8")
		.split(/\r?\n/)
		.map((each) => each.trim())
		.filter((each) => each && !RUNTIME_SIGN_OFF.test(each));
	const line = lines.findLast((each) => ERROR_LINE.test(each)) ?? lines.at(-1);
	return line && oneLine(line).slice(0, 300);
}

function missingModuleIn(log: string): (isOver: boolean) => string | undefined {
	let read = { size: 0, at: performance.now() };
	return (isOver) => {
		const { size } = statSync(log);
		if (size !== read.size) read = { size, at: performance.now() };
		if (!isOver && performance.now() - read.at < SILENT_AFTER_MS)
			return undefined;
		const [line] = MODULE_MISSING.exec(readFileSync(log, "utf8")) ?? [];
		return line && oneLine(line).trim().slice(0, 300);
	};
}

/** Its server ended by its PID tree, only when that PID still runs its command; the port confirmed free; the copies
 * deleted. An older gbench's server still serving keeps its copies and its port, said (T117c). */
export async function stopVersion(
	records: Records,
	version: VersionRecord,
): Promise<void> {
	const { pid, port } = version;
	const root = runFolderOf(records, version);
	const [startedPid, since] = (records.meta.get(startedKey(root)) ?? "")
		.split(" ")
		.map(Number);
	const isOlderServer =
		pid !== undefined &&
		port !== undefined &&
		startedPid !== pid &&
		processIsAlive(pid) &&
		(await portAnswers(port));
	// T117c: it still runs from its copies, on its port: neither is taken from under it
	if (pid && port && isOlderServer) {
		sayOlderServer(records, root, pid, port);
		return;
	}
	if (pid && port)
		await endServer({
			name: version.name,
			pid,
			port,
			...(startedPid === pid ? { since } : {}),
		});
	else if (port) await waitPortFree(port, version.name);
	for (const path of version.copied) {
		// a copy holding a link is unlinked first: never followed
		unlinkLinksIn(join(root, path));
		rmSync(join(root, path), { recursive: true, force: true });
	}
	records.versions.serving(version.name, { copied: [] });
}

/** T114 (R3): a server an older gbench started has no start time to tell it from a later program given its PID: never
 * killed, never waited for; the person told once how to stop it. */
function sayOlderServer(
	records: Records,
	root: string,
	pid: number,
	port: number,
): void {
	if (records.meta.get(olderSaidKey(root)) === String(pid)) return;
	records.meta.set(olderSaidKey(root), String(pid));
	Records.sayOnce(
		records.project.recordsFolder,
		`version server pid ${pid} was started by an older gbench and is not stopped by this one: it still holds port ${port} and its files are kept, so this version starts again only once it ends; stop it: ${treeStopLine(pid)}`,
	);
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

/** The server ended by its PID tree, only while that PID is still the process started then; the port then free. */
async function endServer(server: StartedServer): Promise<void> {
	const { pid, port, since } = server;
	// AGENTS rule 6, T96 #9: a recorded PID ended only while the system says it started by then, never by a command
	// line naming the port (any program can name it)
	if (
		since !== undefined &&
		processIsAlive(pid) &&
		isSameProcess(pid, since, startTimesOf(pid))
	)
		await endProcessTree(pid);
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

const startTimesOf = (pid: number) =>
	new Map(processTable([pid]).map((row) => [row.pid, row.startedMs]));

/** The version's packages installed; false where it needs none. */
async function install(
	version: VersionRecord,
	root: string,
	{ config, inRepo, logsFolder, installLimitMs }: ServeSetting,
): Promise<boolean> {
	const { name } = version;
	const needed = packagesOnDisk(config, root, inRepo);
	if (!needed.install) {
		if (needed.lacking)
			throw new VersionRefused(`${name} not ready: ${needed.lacking}`, []);
		return false;
	}
	const { command, folder } = needed.install;
	const log = join(logsFolder, `${logNameOf(version)}.install.log`);
	const started = spawnServed(
		command,
		join(root, folder),
		log,
		serverEnvironment(),
	);
	const exitCode = await exitOf(started.child, installLimitMs);
	if (exitCode === 0) return true;
	if (exitCode === undefined) await endProcessTree(started.pid);
	throw new VersionRefused(
		`${name}'s install, ${installText(needed.install)}, ${exitCode === undefined ? `ran past ${installLimitMs / 1000} s` : `exited ${exitCode}`}; its log: ${log}`,
		[INSTALL_HINT],
	);
}

/** Where another install than the lockfile's is said. */
const INSTALL_HINT =
	'another install is named in gbench.json: { "versions": { "install": "<command>" } }';

/** A command of the person's config, in the worktree, detached, its output to `log`; its PID. */
function spawnServed(
	command: string,
	cwd: string,
	log: string,
	environment: NodeJS.ProcessEnv,
) {
	try {
		return spawnLogged(command, cwd, log, environment);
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

/**
 * The server's environment with the store hook (store-capture §5): `NODE_OPTIONS` built here from its env file's, as
 * `langgraph dev` ignores the env file's when the process has one (spike B), the copied file never edited; its lines to
 * the version's own capture folder, given its own `hook.json`; replays' seeds from the bench's folder.
 */
function hookedEnvironment(
	records: Records,
	{ name, commit }: VersionRecord,
	folder: string,
	{ hook, source, say }: ServeSetting,
): NodeJS.ProcessEnv {
	const captureFolder = versionCaptureFolderOf(records, name);
	mkdirSync(captureFolder, { recursive: true });
	// T69: gbench.json is the person's bench setup, read from the caller's checkout, never from the version's alone
	const { seed } = hookSettingsOf(source.from);
	const { dataVersion, said } = dataVersionAt(source.from, commit, name);
	if (said) say(said);
	writeHookSettings(captureFolder, [folder], {
		...(seed ? { seed } : {}),
		...(dataVersion === undefined ? {} : { dataVersion }),
	});
	const env = servedEnvFileOf(folder);
	let nodeOptions: string;
	try {
		nodeOptions = hook.nodeOptionsFor(env.text, env.folder);
	} catch (error) {
		// T44: a loader the env file names that is not there refuses before any server starts, never an install's hint
		throw new VersionRefused(
			`${name} not ready: NODE_OPTIONS in ${env.file}: ${(error as Error).message}`,
			[],
		);
	}
	return {
		...serverEnvironment(),
		NODE_OPTIONS: nodeOptions,
		GBENCH_CAPTURE_DIR: captureFolder,
		GBENCH_STORE_SEEDS: storeSeedsFolderOf(records),
	};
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

/** Whether the server answers `/ok` before `limitMs`: one that answers late is waited on (busy), one that refuses or has
 * nothing listening is not. */
async function answersOkWithin(
	port: number,
	limitMs: number,
): Promise<boolean> {
	try {
		const response = await fetch(`${urlOf(port)}/ok`, {
			signal: AbortSignal.timeout(Math.max(READY_PROBE_LIMIT_MS, limitMs)),
		});
		return response.ok;
	} catch {
		return false;
	}
}

async function answersOk(
	port: number,
	limitMs = READY_PROBE_LIMIT_MS,
): Promise<boolean> {
	try {
		const response = await fetch(`${urlOf(port)}/ok`, {
			signal: AbortSignal.timeout(limitMs),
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
