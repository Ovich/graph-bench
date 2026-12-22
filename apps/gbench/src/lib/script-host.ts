// The process a project's scripts run in, apart from the bench (node-replay §3 compare): spawned once and kept while
// scripts are asked of it, so a line of many scripts costs one process, not one each. A call goes by a file and a line on
// its folder; its answer comes back as one JSON line on its stdout, a file the bench reads as it grows. A script is loaded
// again whenever its content changed. A call past its time ends the host; the next call starts another.

import { createHash } from "node:crypto";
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

let host: Host | undefined;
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
	if (host === ended) host = undefined;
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

/** One script on `given` (its inputs, or a probe), in the host, waited for up to `limitMs`. */
export function askHost(
	self: readonly string[],
	file: string,
	given: string,
	limitMs: number,
): HostAnswer {
	const at = host ?? startHost(self);
	host = at;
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
	for (;;) {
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
		Bun.sleepSync(ANSWER_POLL_MS);
	}
}

/** A script as last loaded, by its content: an edit loads it again, its helpers with it. */
const loaded = new Map<string, { hash: string; script: unknown }>();

function scriptAt(file: string): unknown {
	const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
	const held = loaded.get(file);
	if (held?.hash === hash) return held.script;
	// edited: loaded again, with the helpers beside or under it
	if (held)
		for (const key of Object.keys(require.cache))
			if (!relative(dirname(file), key).startsWith(".."))
				delete require.cache[key];
	const script = require(file);
	loaded.set(file, { hash, script });
	return script;
}

/** How often the host looks for its next call, and every how many looks whether the bench is still there. */
const CALL_POLL_MS = 3;
const ALIVE_EVERY = 300;

/** The host's body: each call, by its number in the folder, answered on stdout, one line each, by `answer`. */
export async function serveHost(
	folder: string,
	bench: number,
	answer: (script: unknown, given: unknown) => Promise<unknown>,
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
		let said: HostAnswer;
		try {
			said = { said: await answer(scriptAt(call.file), call.given) };
		} catch (error) {
			said = {
				failed: String((error as Error).message ?? error).split("\n")[0] ?? "",
			};
		}
		// written whole at once: the bench reads it as the file grows
		writeSync(1, `${JSON.stringify({ id, ...said })}\n`);
	}
}
