// A build of the bench and a place to run it in, for the proofs (dev tooling, never shipped): its commands as an agent
// types them, its instance started and stopped, in a bench home of the proof's own. Never the person's.
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { folderHash } from "../../apps/gbench/src/lib/folder-hash";
import { git, gitEnvironment } from "../../apps/gbench/src/lib/git";
import { instanceLogIn } from "../../apps/gbench/src/lib/instance-log";
import { processIsAlive } from "../../apps/gbench/src/lib/process-alive";
import { endProcessTree } from "../../apps/gbench/src/lib/process-tree";
import { withoutRealKey } from "../real-key.mjs";

/** Where the stand-in's Agent Server listens; a bench takes its own port, a free one of its range (folder-port.ts). */
export const STAND_IN_PORT = 47_821;

const THIS_CHECKOUT = resolve(import.meta.dir, "..", "..");
const INSTALL_LIMIT_MS = 5 * 60_000;
/** Its records upgraded, its page bundled from source: a start answers within this. */
const START_LIMIT_MS = 3 * 60_000;
const COMMAND_LIMIT_MS = 10 * 60_000;
/** A command whose bench has stopped says so and ends by itself within this. */
const CUT_OFF_LIMIT_MS = 5_000;

export interface Build {
	name: string;
	/** The sources it runs from. */
	root: string;
}

/** A folder of the proof's own, short: a version's files pass Windows' 260 characters under a longer one. */
export const scratchFolder = (): string =>
	realpathSync.native(mkdtempSync(join(tmpdir(), "gbpp-")));

/** Removes a folder the proof made; one a program still holds is left to the temp folder's own clean-up. */
export function removeScratch(folder: string): void {
	try {
		rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
	} catch {
		console.error(`left behind: ${folder}`);
	}
}

/** The bench of this checkout as it stands, or of a git ref, its files taken out of git and its packages installed. */
export function buildOf(ref: string | undefined, scratch: string): Build {
	if (!ref) return { name: "this checkout", root: THIS_CHECKOUT };
	const archive = git(
		THIS_CHECKOUT,
		"archive",
		"-o",
		join(scratch, "build.tar"),
		ref,
	);
	if (!archive.isDone)
		throw new Error(`no build of ${ref}: ${archive.refusal}`);
	const root = join(scratch, "build");
	mkdirSync(root);
	// by a relative name: a `C:` path is a remote host to tar
	for (const [command, folder] of [
		[["tar", "-xf", "build.tar", "-C", "build"], scratch],
		[[process.execPath, "install", "--frozen-lockfile"], root],
	] as const) {
		const ran = Bun.spawnSync([...command], {
			cwd: folder,
			env: gitEnvironment(),
			timeout: INSTALL_LIMIT_MS,
			windowsHide: true,
		});
		if (!ran.success)
			throw new Error(`${command.join(" ")} of ${ref}: ${ran.stderr}`);
	}
	return { name: ref, root };
}

/** Where a bench runs: its home and the project it serves, both under `root`. */
export interface Place {
	root: string;
	home: string;
	project: string;
}

/** The project's own folder in the bench home, where its records are. */
export const recordsFolderOf = ({ home, project }: Place): string =>
	join(home, "projects", folderHash(realpathSync.native(project)));

/** The place as it stands, to be put back as often as asked, at the same path: every path an answer names is the same. */
export function snapshotOf(place: Place, scratch: string): () => void {
	const kept = join(scratch, "as-given");
	cpSync(place.root, kept, { recursive: true });
	return () => {
		rmSync(place.root, { recursive: true, force: true, maxRetries: 10 });
		cpSync(kept, place.root, { recursive: true });
	};
}

export interface CommandAnswer {
	exit: number | null;
	text: string;
	ms: number;
}

export interface Bench {
	url: string;
	/** How long the command that started it took. */
	startedMs: number;
	command: (...args: string[]) => Promise<CommandAnswer>;
	/** What its process holds now, in MB. */
	memory: () => number;
	/** Why the bench started is there no more, whatever a command started since; undefined while it is. */
	whyGone: () => string | undefined;
	/** Everything it started ended: its versions' servers, the commands still typed, a bench one of them started. */
	stop: () => Promise<void>;
}

/** The environment of a bench of the proof's: its own home, no index, no server looked for, no model key. */
const environmentOf = ({ home }: Place) => {
	const {
		GBENCH_CAPTURE_DIR: _capture,
		GBENCH_BUILD: _build,
		GBENCH_HOT: _hot,
		...shell
	} = withoutRealKey(gitEnvironment(), () => undefined);
	return {
		...shell,
		GBENCH_HOME: home,
		GBENCH_NO_HUB: "1",
		GBENCH_NO_DISCOVER: "1",
		GBENCH_NO_UPDATE_CHECK: "1",
	};
};

async function commandIn(
	build: Build,
	place: Place,
	args: readonly string[],
	typed: Set<Bun.Subprocess>,
): Promise<CommandAnswer> {
	const began = performance.now();
	const ran = Bun.spawn(
		[
			process.execPath,
			"--no-env-file",
			join(build.root, "apps", "gbench", "src", "main.ts"),
			...args,
		],
		{
			cwd: place.project,
			env: environmentOf(place),
			stdout: "pipe",
			stderr: "pipe",
			windowsHide: true,
			timeout: COMMAND_LIMIT_MS,
		},
	);
	typed.add(ran);
	void ran.exited.then(() => typed.delete(ran));
	const [out, errors, exit] = await Promise.all([
		new Response(ran.stdout).text(),
		new Response(ran.stderr).text(),
		ran.exited,
	]);
	return { exit, text: `${out}${errors}`, ms: performance.now() - began };
}

/** The process and the port the bench wrote down as it started. */
function recordedIn({ home }: Place): { pid: number | null; port: number } {
	const [name = ""] = readdirSync(join(home, "instances")).filter((each) =>
		/^[0-9a-f]+\.json$/.test(each),
	);
	return JSON.parse(readFileSync(join(home, "instances", name), "utf8"));
}

/** The memory a process holds, in MB, as the system counts it. */
function memoryOf(pid: number): number {
	const [line, bytesEach] =
		process.platform === "win32"
			? [
					[
						"powershell",
						"-NoProfile",
						"-Command",
						`(Get-Process -Id ${pid}).WorkingSet64`,
					],
					1,
				]
			: [["ps", "-o", "rss=", "-p", String(pid)], 1_024];
	const said = Bun.spawnSync(line as string[], { windowsHide: true });
	return Math.round((Number(said.stdout) * (bytesEach as number)) / 2 ** 20);
}

/** What the bench's log says last, by kind and time: its words may be a person's. */
function lastLogged(place: Place): string[] {
	const log = instanceLogIn(recordsFolderOf(place));
	if (!existsSync(log)) return ["nothing in its log"];
	const kinds = readFileSync(log, "utf8")
		.split("\n")
		.flatMap((line) => /^\d{4}-\S+Z [^:]+(?=:)/.exec(line) ?? []);
	return [`last in its log: ${kinds.slice(-3).join(", ") || "nothing"}`];
}

/** The bench of `build` started in `place`, once it answers. */
export async function benchStarted(build: Build, place: Place): Promise<Bench> {
	const typed = new Set<Bun.Subprocess>();
	const command = (...args: string[]) => commandIn(build, place, args, typed);
	const stopRecorded = async () => {
		const pid = existsSync(join(place.home, "instances"))
			? recordedIn(place).pid
			: null;
		await command("--stop");
		if (pid && processIsAlive(pid)) await endProcessTree(pid);
	};
	const stop = async () => {
		await stopRecorded();
		if (!typed.size) return;
		const left = [...typed];
		await Promise.race([
			Promise.all(left.map(({ exited }) => exited)),
			Bun.sleep(CUT_OFF_LIMIT_MS),
		]);
		for (const { pid } of typed) await endProcessTree(pid);
		// one cut off may have started a bench of its own meanwhile
		await stopRecorded();
	};
	const deadline = performance.now() + START_LIMIT_MS;
	let started = await command();
	while (recordedIn(place).pid === null && performance.now() < deadline)
		started = await command();
	const { pid, port } = recordedIn(place);
	if (pid === null || started.exit !== 0) {
		await stop();
		throw new Error(
			`the bench of ${build.name} did not start: ${started.text}`,
		);
	}
	const whyGone = () => {
		if (processIsAlive(pid)) return undefined;
		const now = recordedIn(place);
		return [
			`the bench (pid ${pid}) ended by itself`,
			...(now.pid === pid || now.pid === null
				? []
				: [`a command started another (pid ${now.pid})`]),
			...lastLogged(place),
		].join("; ");
	};
	return {
		url: `http://127.0.0.1:${port}`,
		startedMs: started.ms,
		command,
		memory: () => memoryOf(pid),
		whyGone,
		stop,
	};
}

/** Throws where another proof on this machine holds the stand-in's port: said before records are made for minutes. */
export function standInPortFree(): void {
	try {
		Bun.listen({
			hostname: "127.0.0.1",
			port: STAND_IN_PORT,
			socket: { data() {} },
		}).stop(true);
	} catch {
		throw new Error(
			`port ${STAND_IN_PORT} is held: another proof runs on this machine, one at a time`,
		);
	}
}

/** The stand-in's Agent Server, up; its `stop` ends it. */
export async function standInServed(graph: string): Promise<() => void> {
	const server = Bun.spawn(
		[
			process.execPath,
			"--no-env-file",
			join(import.meta.dir, "stand-in-server.ts"),
			String(STAND_IN_PORT),
			graph,
		],
		{ stdout: "pipe", stderr: "inherit", windowsHide: true },
	);
	const said = await Promise.race([
		server.stdout.getReader().read(),
		Bun.sleep(30_000),
	]);
	if (!said?.value) {
		server.kill();
		throw new Error(`the stand-in did not start on port ${STAND_IN_PORT}`);
	}
	return () => server.kill();
}
