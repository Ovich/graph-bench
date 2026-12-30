// T116a, T117b: whether a hooked app writes a project's capture folder now: a live writer of a file there that is still
// the process that began it; a pid the system gave to a later program writes nothing.
import { afterAll, expect, test } from "bun:test";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
	hookedAppFolders,
	isHookedAppRunning,
	type ProcessProbe,
} from "./capture-writers";

// live processes of their own: a verdict is kept per pid for the whole test process
const [child, reused] = [0, 1].map(() =>
	Bun.spawn(["bun", "-e", "setInterval(() => {}, 1000)"], {
		windowsHide: true,
	}),
) as [ReturnType<typeof Bun.spawn>, ReturnType<typeof Bun.spawn>];
afterAll(() => {
	child.kill();
	reused.kill();
});

/** The system as the test says it: each pid started at `startedAt`. */
const probeStartingAt = (startedAt: number): ProcessProbe => ({
	listeningPid: () => null,
	parents: () => new Map(),
	commandLines: () => new Map(),
	startedAt: (pids) => new Map(pids.map((pid) => [pid, startedAt])),
});

/** A capture folder holding one file of `pid`, its first line written at `writtenAt`. */
function folderWith(pid: number, writtenAt: number): string {
	const folder = mkdtempSync(join(tmpdir(), "gbench-hooked-"));
	writeFileSync(
		join(folder, `${pid}.jsonl`),
		`${JSON.stringify({ t: writtenAt, pid, type: "status", phase: "load" })}\n`,
	);
	return folder;
}

test("T117b: a live pid that began its capture file is a hooked app running", () => {
	const now = Date.now();
	expect(
		isHookedAppRunning(folderWith(child.pid, now), probeStartingAt(now - 1000)),
	).toBe(true);
});

test("T117b: a live pid the system started after the file's first line is a later program: no hooked app running", () => {
	const now = Date.now();
	expect(
		isHookedAppRunning(
			folderWith(reused.pid, now - 2 * 86_400_000),
			probeStartingAt(now),
		),
	).toBe(false);
});

test("T117b: no capture file and no record's app: none running", () => {
	expect(
		isHookedAppRunning(mkdtempSync(join(tmpdir(), "gbench-hooked-"))),
	).toBe(false);
});

test("T132: an app a gbench record runs on another build's hook, by its load mark: running, its capture folder named as the system wrote it", () => {
	const saved = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-home-"));
	try {
		const folder = mkdtempSync(join(tmpdir(), "gbench-hooked-"));
		// an older build's hook folder, beside this build's: its load mark, the record's pid, the app's start, its folder
		const loaded = join(
			process.env.GBENCH_HOME,
			"capture",
			"0.0.1-0123456789ab",
			"loaded",
		);
		mkdirSync(loaded, { recursive: true });
		const named =
			process.platform === "win32"
				? folder.toUpperCase().replaceAll("\\", "/")
				: `${folder}/`;
		writeFileSync(
			join(loaded, String(child.pid)),
			`${process.pid} ${Date.now()} ${named}`,
		);
		expect(isHookedAppRunning(folder, probeStartingAt(Date.now() - 1000))).toBe(
			true,
		);
	} finally {
		if (saved === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = saved;
	}
});

test("an app of several hooked processes: the system is asked once for all of them, then never again", () => {
	const saved = process.env.GBENCH_HOME;
	const home = mkdtempSync(join(tmpdir(), "gbench-home-"));
	process.env.GBENCH_HOME = home;
	const app = [0, 1, 2, 3, 4].map(() =>
		Bun.spawn(["bun", "-e", "setInterval(() => {}, 1000)"], {
			windowsHide: true,
		}),
	);
	try {
		const now = Date.now();
		const captureFolder = mkdtempSync(join(tmpdir(), "gbench-hooked-"));
		const loaded = join(home, "capture", "0.0.1-0123456789ab", "loaded");
		mkdirSync(loaded, { recursive: true });
		app.forEach(({ pid }, at) => {
			// two of them have kept a call, the others only their load mark
			if (at < 2)
				writeFileSync(
					join(captureFolder, `${pid}.jsonl`),
					`${JSON.stringify({ t: now, pid, type: "status", phase: "load" })}\n`,
				);
			else
				writeFileSync(
					join(loaded, String(pid)),
					`${process.pid} ${now} ${captureFolder}\n${home}`,
				);
		});
		const asked: number[][] = [];
		const probe = probeStartingAt(now - 1000);
		const read = () =>
			hookedAppFolders(captureFolder, home, {
				...probe,
				startedAt: (pids) => {
					asked.push(pids);
					return new Map(pids.map((pid) => [pid, now - 1000]));
				},
			});
		expect(read()).toEqual([home]);
		read();
		expect(asked.map((pids) => pids.toSorted())).toEqual([
			app.map(({ pid }) => pid).toSorted(),
		]);
	} finally {
		for (const each of app) each.kill();
		if (saved === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = saved;
	}
});

test("the Node hook's load mark says where its app runs, before a call is kept", async () => {
	// as the bench writes it to its home: a hook of the source tree marks nothing
	const build = join(
		mkdtempSync(join(tmpdir(), "gbench-home-")),
		"capture",
		"0.0.1-abc",
	);
	cpSync(
		join(import.meta.dir, "..", "..", "capture", "node"),
		join(build, "node"),
		{
			recursive: true,
		},
	);
	const cwd = realpathSync.native(mkdtempSync(join(tmpdir(), "gbench-app-")));
	// node itself: a version manager's `node` starts it as another process, with an id of its own
	const node = Bun.spawnSync(["node", "-p", "process.execPath"], {
		windowsHide: true,
	});
	const app = Bun.spawn(
		[
			node.stdout.toString().trim(),
			"--import",
			pathToFileURL(join(build, "node", "capture.mjs")).href,
			"-e",
			"",
		],
		{
			cwd,
			windowsHide: true,
			env: {
				...process.env,
				CI: undefined,
				GBENCH_CAPTURE_DIR: "C:/kept here",
				GBENCH_RECORD_PID: String(process.pid),
			},
		},
	);
	await app.exited;
	const mark = readFileSync(join(build, "loaded", String(app.pid)), "utf8");
	expect(mark.split("\n")).toEqual([
		expect.stringMatching(new RegExp(`^${process.pid} \\d+ C:/kept here$`)),
		cwd,
	]);
});
