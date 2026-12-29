// The process a project's scripts run in, apart from the bench (node-replay §3 compare): spawned once and kept while
// scripts are asked of it, so a line of many scripts costs one process, not one each. A call goes by a file and a line on
// its folder; its answer comes back as one JSON line on its stdout, a file the bench reads as it grows. A script is loaded
// again whenever its content changed. A call past its time ends the host; the next call starts another.

import {
	closeSync,
	existsSync,
	fstatSync,
	mkdtempSync,
	openSync,
	readFileSync,
	readSync,
	renameSync,
	rmSync,
	writeFileSync,
	writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { type Subprocess, spawn } from "bun";
import { processIsAlive } from "./process-alive";
import { scriptFiles, scriptHash } from "./script-files";

/** The hidden verb the bench runs its script host under. */
export const SCRIPT_HOST_VERB = "__script";

/** How long a host waits unasked before it ends. */
const HOST_IDLE_MS = 15_000;
/** How often the answer file is read while a call is out. */
const ANSWER_POLL_MS = 2;

/** One call's answer: what the script said, or why it could not. */
type HostAnswer = { said: unknown } | { failed: string };

interface Host {
	process: Subprocess<"pipe", "ignore", "ignore">;
	folder: string;
	out: number;
	read: number;
	pending: string;
	answers: Map<number, HostAnswer>;
	next: number;
	idle?: ReturnType<typeof setTimeout>;
}

/** The host the commands' scripts run in, and the one of those read for the page alone: a slow script there holds no command up. */
const hosts: { commands?: Host; page?: Host } = {};
/** How many hosts this process started: a line's cost, said by its tests. */
let started = 0;
export const hostsStarted = (): number => started;

function startHost(self: readonly string[]): Host {
	const folder = mkdtempSync(join(tmpdir(), "gbench-scripts-"));
	const outPath = join(folder, "answers.jsonl");
	writeFileSync(outPath, "");
	const child = spawn({
		cmd: [...self, SCRIPT_HOST_VERB, folder, String(process.pid)],
		// never written: the bench's end closes it on every system, and the host ends with it (T104 M2)
		stdin: "pipe",
		stdout: Bun.file(outPath),
		stderr: Bun.file(join(folder, "errors.log")),
		windowsHide: true,
	}) as unknown as Host["process"];
	// the bench's own process may end with it waiting: it ends once the bench's process is gone
	child.unref();
	started++;
	return {
		process: child,
		folder,
		out: openSync(outPath, "r"),
		read: 0,
		pending: "",
		answers: new Map(),
		next: 1,
	};
}

function endHost(ended: Host): void {
	if (hosts.commands === ended) delete hosts.commands;
	if (hosts.page === ended) delete hosts.page;
	clearTimeout(ended.idle);
	ended.process.kill();
	closeSync(ended.out);
	rmSync(ended.folder, { recursive: true, force: true });
}

/** What the host wrote since the last read, each whole line kept by its call's number. */
function readAnswers(at: Host): void {
	const size = fstatSync(at.out).size;
	if (size <= at.read) return;
	const chunk = Buffer.alloc(size - at.read);
	at.read += readSync(at.out, chunk, 0, chunk.length, at.read);
	const lines = (at.pending + chunk.toString("utf8")).split("\n");
	at.pending = lines.pop() ?? "";
	for (const line of lines.filter(Boolean)) {
		const { id, ...answer } = JSON.parse(line) as { id: number } & HostAnswer;
		at.answers.set(id, answer);
	}
}

/** The first line of what the host said on stderr, for a host that ended unasked. */
const lastWords = (at: Host): string =>
	readFileSync(join(at.folder, "errors.log"), "utf8").trim().split("\n")[0] ||
	"it ended";

/** A call left with a host: its answer once it is there, or why there is none by now; undefined while it is out. */
function askedOf(
	at: Host,
	file: string,
	given: string,
	limitMs: number,
): () => HostAnswer | undefined {
	clearTimeout(at.idle);
	const id = at.next++;
	// whole or not there: the host never reads half a call
	const call = join(at.folder, `${id}.json`);
	writeFileSync(
		`${call}.part`,
		`{"file":${JSON.stringify(file)},"given":${given}}`,
	);
	renameSync(`${call}.part`, call);
	const deadline = performance.now() + limitMs;
	return () => {
		readAnswers(at);
		const answer = at.answers.get(id);
		if (answer) {
			at.answers.delete(id);
			at.idle = setTimeout(() => endHost(at), HOST_IDLE_MS);
			at.idle.unref?.();
			return answer;
		}
		if (at.process.exitCode !== null || at.process.signalCode !== null) {
			const words = lastWords(at);
			endHost(at);
			return { failed: words };
		}
		if (performance.now() >= deadline) {
			endHost(at);
			return { failed: `took over ${Math.round(limitMs / 1000)} s` };
		}
		return undefined;
	};
}

/** One script on `given` (its inputs, or a probe), in the commands' host, waited for up to `limitMs`. */
export function askHost(
	self: readonly string[],
	file: string,
	given: string,
	limitMs: number,
): HostAnswer {
	hosts.commands ??= startHost(self);
	const answerNow = askedOf(hosts.commands, file, given, limitMs);
	for (;;) {
		const answer = answerNow();
		if (answer) return answer;
		Bun.sleepSync(ANSWER_POLL_MS);
	}
}

/** How often a page's call is looked at: the bench does its own work between two looks. */
const ASIDE_POLL_MS = 15;
let asideBefore: Promise<unknown> = Promise.resolve();

/** The same for the page, in a host of its own, one call after another: the bench goes on meanwhile (AGENTS rule 0f). */
export function askHostAside(
	self: readonly string[],
	file: string,
	given: string,
	limitMs: number,
): Promise<HostAnswer> {
	const mine = asideBefore.then(async () => {
		hosts.page ??= startHost(self);
		const answerNow = askedOf(hosts.page, file, given, limitMs);
		for (;;) {
			const answer = answerNow();
			if (answer) return answer;
			await Bun.sleep(ASIDE_POLL_MS);
		}
	});
	asideBefore = mine.catch(() => undefined);
	return mine;
}

/** A script as last loaded, by its content and that of the files it imports: an edit of any loads them again. */
const loaded = new Map<string, { hash: string; script: unknown }>();

function scriptAt(file: string): unknown {
	const hash = scriptHash(file) ?? "";
	const held = loaded.get(file);
	if (held?.hash === hash) return held.script;
	// edited, or a file it imports: loaded again, with the helpers beside or under it and those it names elsewhere
	if (held) {
		const named = scriptFiles(file);
		for (const key of Object.keys(require.cache))
			if (named.has(key) || !relative(dirname(file), key).startsWith(".."))
				delete require.cache[key];
	}
	const script = require(file);
	loaded.set(file, { hash, script });
	return script;
}

/** How often the host looks for its next call, and every how many looks whether the bench is still there. */
const CALL_POLL_MS = 3;
const ALIVE_EVERY = 300;

/** The host's body: each call, by its number in the folder, answered on stdout, one line each, by `answer`, which gives JSON. */
export async function serveHost(
	folder: string,
	bench: number,
	answer: (script: unknown, given: unknown) => Promise<string>,
): Promise<void> {
	// the bench's end closes its pipe at once (T104 M2): on macOS the polls below, a pid looked at every second or more,
	// left the host running past the bench's tests
	const ended = () => {
		rmSync(folder, { recursive: true, force: true });
		process.exit(0);
	};
	process.stdin.on("end", ended);
	process.stdin.on("close", ended);
	process.stdin.resume();
	for (let id = 1; ; id++) {
		const path = join(folder, `${id}.json`);
		for (let looks = 1; !existsSync(path); looks++) {
			if (looks % ALIVE_EVERY === 0 && !processIsAlive(bench)) {
				rmSync(folder, { recursive: true, force: true });
				return;
			}
			await Bun.sleep(CALL_POLL_MS);
		}
		const call = JSON.parse(readFileSync(path, "utf8")) as {
			file: string;
			given: unknown;
		};
		let said: string;
		try {
			said = `"said":${await answer(scriptAt(call.file), call.given)}`;
		} catch (error) {
			const [failed] = String((error as Error).message ?? error).split("\n");
			said = `"failed":${JSON.stringify(failed)}`;
		}
		// written whole at once: the bench reads it as the file grows
		writeSync(1, `{"id":${id},${said}}\n`);
	}
}
