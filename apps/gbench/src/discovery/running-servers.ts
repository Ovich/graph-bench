// The LangGraph dev servers running on this machine, each with the folder it serves, as the process list tells it: the
// server's own command line, beside the port its process listens on. No port is asked.
import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { checkoutOf } from "../lib/repository";
import { Project, START_PORT } from "../project";
import { discoveryOff, PROCESS_LIST_LIMIT_MS } from "./consts";

export interface RunningServer {
	/** Where it listens, `localhost` first where that reaches it. */
	urls: string[];
	/** Its `langgraph.json`'s folder; none when its process does not tell: Python's on Windows, unless by `--config`. */
	folder?: string | undefined;
	/** Served with reload on (T29): a file watcher beside it, which an agent never needs. */
	reloads?: boolean;
}

interface Listener {
	pid: number;
	url: string;
	port: number;
}

/** A command's output, whatever it exits with; refused past the limit, so a slow answer is never read as "none". */
async function outputOf(...command: [string, ...string[]]): Promise<string> {
	if (!Bun.which(command[0])) return "";
	const child = Bun.spawn(command, { stderr: "ignore", windowsHide: true });
	let isLate = false;
	const limit = setTimeout(() => {
		isLate = true;
		child.kill();
	}, PROCESS_LIST_LIMIT_MS);
	const text = await new Response(child.stdout).text();
	clearTimeout(limit);
	if (isLate) throw new Error(`${command[0]}: no answer in time`);
	return text;
}

const isWindows = process.platform === "win32";

/** `netstat`'s line, its state word in the system's language: what listens has no far end. */
const NETSTAT_LINE =
	/^\s*TCP\s+(\S+):(\d+)\s+(?:0\.0\.0\.0|\[::\]):0\s.*?(\d+)\s*$/;
const LOOPBACK_OF: Record<string, string> = {
	"0.0.0.0": "127.0.0.1",
	"*": "127.0.0.1",
	"[::]": "[::1]",
};

/** What listens on this machine now: each socket's address and its process. */
export async function listeners(): Promise<Listener[]> {
	const said = isWindows
		? await outputOf("netstat", "-ano")
		: await outputOf("lsof", "-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn");
	// `lsof` says a process once, `p<pid>`, then `n<host>:<port>` for each of its sockets
	let holder = "";
	return said.split("\n").flatMap((line) => {
		if (line.startsWith("p")) holder = line.slice(1);
		const [, host = "", port, pid = holder] =
			(isWindows ? NETSTAT_LINE : /^n(.+):(\d+)$/).exec(line) ?? [];
		const url = `http://${LOOPBACK_OF[host] ?? host}:${port}`;
		return port ? [{ pid: Number(pid), url, port: Number(port) }] : [];
	});
}

const ON_LOOPBACK = /^(?:http:\/\/)?(?:127\.0\.0\.1|\[::1\]):(\d+)$/;

/** A loopback address by `localhost`, where that reaches this very server: no other process holds its port there. */
function byLocalhost(address: string, all: Listener[]): string {
	const port = Number(ON_LOOPBACK.exec(address)?.[1]);
	const there = all.filter(
		(each) => each.port === port && ON_LOOPBACK.test(each.url),
	);
	const isOne = [
		new Set(there.map(({ url }) => url)),
		new Set(there.map(({ pid }) => pid)),
	].some(({ size }) => size === 1);
	return isOne ? `http://localhost:${port}` : address;
}

/** Addresses by `localhost` where it reaches the same server, each once. Listening ports read, none asked. */
export async function namedByLocalhost(
	addresses: readonly string[],
): Promise<string[]> {
	const all = await listeners();
	return [...new Set(addresses.map((each) => byLocalhost(each, all)))];
}

const portOf = (url: string): number => Number(new URL(url).port);

/**
 * The port a start command names: the checkout's own server's, else the usual one or the next; never one that something
 * listens on, or that another checkout's server has.
 */
export async function startPort(
	servers: { list(): { url: string }[]; elsewhere(): string[] } | undefined,
	listening = discoveryOff()
		? Promise.resolve([])
		: listeners().catch((): Listener[] => []),
): Promise<number> {
	const taken = new Set([
		0,
		...(servers?.elsewhere() ?? []).map(portOf),
		...(await listening).map(({ port }) => port),
	]);
	const own = (servers?.list() ?? []).map(({ url }) => portOf(url));
	let port = own.find((each) => !taken.has(each)) ?? START_PORT;
	while (taken.has(port)) port++;
	return port;
}

/** The command lines that hold `named`, by pid, of every process: a server's watcher listens on nothing. */
async function commandLinesWith(
	named: string,
): Promise<[pid: number, command: string][]> {
	const said = isWindows
		? await outputOf(
				"powershell.exe",
				"-NoProfile",
				"-NonInteractive",
				"-Command",
				`[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter "CommandLine LIKE '%${named}%'" | ForEach-Object { "$($_.ProcessId) $($_.CommandLine -replace '\\s+',' ')" }`,
			)
		: await outputOf("ps", "-ww", "-o", "pid=,args=", "-A");
	return said.split("\n").flatMap((line) => {
		const [, pid, command = ""] = /^\s*(\d+) (.*?)\s*$/.exec(line) ?? [];
		return command.includes(named) ? [[Number(pid), command]] : [];
	});
}

/** JS: the settings its CLI starts the server with, as JSON in the command line, its quotes escaped on Windows. */
const JS_SERVER = /langgraph-api.*?\\?"cwd\\?":\\?"(.*?)\\?"/;
const PYTHON_SERVER = /langgraph(?:_cli|\.exe)?["']?\s+dev\b/;
const PYTHON_CONFIG = /\s(?:--config|-c)[= ]"?(.+?)"?(?=\s-|\s*$)/;
const NAMED_PORT = /(?<!debug-)port(?:\\?":|[= ])(\d+)/;

/** JS's CLI runs its server under `tsx watch` (or `node --watch`) unless told `--no-reload`. */
const JS_WATCHER = /\s(?:--)?watch\s/;

/** What a dev server's command line says of it; undefined for any other program. */
export function serverOf(
	command: string,
):
	| { port: number; folder?: string; config?: string; reloads: boolean }
	| undefined {
	const port = Number(NAMED_PORT.exec(command)?.[1]);
	const js = JS_SERVER.exec(command)?.[1];
	if (js)
		return {
			port,
			folder: JSON.parse(`"${js}"`) as string,
			reloads: JS_WATCHER.test(command),
		};
	if (!PYTHON_SERVER.test(command)) return undefined;
	return {
		port,
		config: PYTHON_CONFIG.exec(command)?.[1] ?? "langgraph.json",
		reloads: !command.includes("--no-reload"),
	};
}

/** A JS server reloads when a watcher process runs it: its command line names the same port and folder, and `watch`. */
function reloadsUnder(
	server: NonNullable<ReturnType<typeof serverOf>>,
	all: (ReturnType<typeof serverOf> | undefined)[],
): boolean {
	return (
		server.reloads ||
		all.some(
			(other) =>
				other?.reloads === true &&
				other.port === server.port &&
				other.folder === server.folder,
		)
	);
}

/** The folder of a config named from where its process was started, which Windows tells no one. */
async function folderOf(
	pid: number,
	config: string,
): Promise<string | undefined> {
	if (isAbsolute(config)) return dirname(config);
	const said = isWindows
		? ""
		: await outputOf("lsof", "-a", "-p", `${pid}`, "-d", "cwd", "-Fn");
	const from = /^n(.+)$/m.exec(said)?.[1];
	return from && dirname(resolve(from, config));
}

/** The last reading and what listened then: the processes are read again only once that changed. */
let last: { key: string; servers: RunningServer[] } | undefined;

/** `named`: what their command lines hold, narrowed in a test to its own processes; `listening`, what listens now. */
export async function runningServers(
	named = "langgraph",
	listening = listeners(),
): Promise<RunningServer[]> {
	const all = await listening;
	const key = JSON.stringify([named, all]);
	if (last?.key === key) return last.servers;
	const pids = new Set(all.map((each) => each.pid));
	const lines = await commandLinesWith(named);
	const said = lines.map(([, command]) => serverOf(command));
	const servers: RunningServer[] = [];
	for (const [index, [pid]] of lines.entries()) {
		const server = said[index];
		if (!server || !pids.has(pid)) continue;
		const own = all.filter((each) => each.pid === pid);
		// the port it was told, else the free one it took instead; never a debugger's beside it
		const socket = own.find(({ port }) => port === server.port) ?? own[0];
		const urls = own
			.filter(({ port }) => port === socket?.port)
			.map(({ url }) => url);
		servers.push({
			urls: [...new Set([byLocalhost(urls[0] ?? "", all), ...urls])],
			folder: server.folder ?? (await folderOf(pid, server.config ?? "")),
			reloads: reloadsUnder(server, said),
		});
	}
	last = { key, servers };
	return servers;
}

const isSame = (one = "/", other = "/") => relative(one, other) === "";

/** The project's servers in this checkout: run from its folder or below, or from its `langgraph.json`'s folder above. */
export function ownServers(
	folder: string,
	running: RunningServer[],
): RunningServer[] {
	const root = checkoutOf(folder)?.root;
	const config = Project.find(folder)?.folder ?? folder;
	return running.filter((server) => {
		if (!server.folder || !existsSync(server.folder)) return false;
		const served = realpathSync.native(server.folder);
		const below = relative(folder, served);
		const isBelow = !below.startsWith("..") && !isAbsolute(below);
		// a worktree kept inside this checkout is another one
		return (
			isSame(checkoutOf(served)?.root, root) &&
			(isBelow || isSame(config, served))
		);
	});
}
