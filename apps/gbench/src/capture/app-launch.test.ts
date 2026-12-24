// `gbench record <app command…>` (CLI decision 1) through the real CLI and instance, under a scratch home: the app's
// output, exit code and environment (the hook loaded, this checkout's capture folder), recording on only while it runs,
// the person's yes asked first, refused under NODE_ENV=production, and from Windows PowerShell as from sh.
import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { processIsAlive } from "../lib/process-alive";
import {
	appsOutlivingTheirRecord,
	cmdExeWords,
	holdsLifelineForAppServers,
	LifelineSquatted,
	outlivedAppLine,
	recordAppAnswer,
	recordLifelinePath,
} from "./app-launch";
import { hasLoadedHookSince } from "./hook-files";

const entry = join(import.meta.dir, "..", "main.ts");
const home = mkdtempSync(join(tmpdir(), "gbench-record-app-"));
const project = join(home, "app");
mkdirSync(project);
writeFileSync(
	join(project, "langgraph.json"),
	'{"node_version":"22","graphs":{"intake":"./g.ts:graph"}}',
);
const env = {
	...process.env,
	HOME: home,
	USERPROFILE: home,
	GBENCH_HOME: join(home, "bench-home"),
	GBENCH_NO_HUB: "1",
	GBENCH_NO_DISCOVER: "1",
	NODE_ENV: "development",
};
const gbench = (args: string[], more: Record<string, string> = {}) =>
	spawnSync("bun", ["--no-env-file", entry, ...args], {
		cwd: project,
		env: { ...env, ...more },
		encoding: "utf8",
		windowsHide: true,
		timeout: 60_000,
	});
afterAll(() => gbench(["--stop"]));

/** The app: says what it was started with, then ends with exit code 3. */
const APP = [
	"bun",
	"-e",
	"console.log('app says', process.argv.slice(1).join(' '), '|', process.env.GBENCH_CAPTURE_DIR, '|', process.env.NODE_OPTIONS); process.exit(3)",
	"--",
	"--port",
	"8080",
];

test("the app runs with the hook, its flags untouched, its output and exit code passed through; recording is turned on and stays on until record off (T116a)", () => {
	const ran = gbench(["record", "--", ...APP]);
	const lines = ran.stdout.split("\n");
	expect(lines[0]).toMatch(
		/^app pid \d+ · Node v\d+.* · store capture .* · cases recorded: intake 0$/,
	);
	const said = lines.find((line) => line.startsWith("app says")) ?? "";
	expect(said).toContain("--port 8080");
	expect(said).toContain(join("capture"));
	expect(said).toMatch(/--import "file:\/\/.*capture\.mjs"/);
	expect(ran.stdout).toContain(
		"app exited with code 3 · recording on until gbench record off",
	);
	expect(ran.status).toBe(1);
	// T116a: on after the app ended, since when said by record (the brief's line) and doctor
	const since =
		/recording on for app \(all its checkouts\) \(rec \d+, since [\d:]+\) \(no hooked app running\)/;
	expect(gbench(["record"]).stdout).toMatch(since);
	expect(gbench(["doctor"]).stdout).toMatch(since);

	const again = gbench(["record", "--", ...APP]);
	expect(again.stdout).toContain(
		"app exited with code 3 · recording still on, as before",
	);
	expect(gbench(["record", "off"]).stdout).toContain("recording: off");
	expect(gbench(["record"]).stdout).toContain("recording: off");
}, 180_000);

test("gbench run by `npx --package … gbench`: the app's own npx keeps its words' meaning, npm exec's call left out of its env (V3-8)", () => {
	const ran = gbench(
		[
			"record",
			"--",
			"bun",
			"-e",
			"console.log('app sees', process.env.npm_config_package ?? 'no package', '|', process.env.npm_config_call ?? 'no call', '|', process.env.npm_command)",
		],
		{
			npm_command: "exec",
			npm_config_package: "graph-bench-0.3.0.tgz",
			npm_config_call: "gbench",
		},
	);
	expect(ran.stdout).toContain("app sees no package | no call | exec");
}, 60_000);

test("refused under NODE_ENV=production, nothing started", () => {
	const ran = gbench(["record", ...APP], {
		NODE_ENV: "production",
	});
	expect(ran.status).toBe(2);
	expect(ran.stdout).toContain("NODE_ENV is production");
	expect(ran.stdout).not.toContain("app says");
}, 60_000);

test.skipIf(process.platform !== "win32")(
	"from Windows PowerShell: the same output and exit code",
	() => {
		const ran = spawnSync(
			"powershell.exe",
			[
				"-NoProfile",
				"-Command",
				`bun '${entry}' record bun -e "console.log('ps app'); process.exit(5)"; exit $LASTEXITCODE`,
			],
			{
				cwd: project,
				env,
				encoding: "utf8",
				windowsHide: true,
				timeout: 60_000,
			},
		);
		expect(ran.stdout).toContain("ps app");
		expect(ran.stdout).toContain("app exited with code 5");
		expect(ran.status).toBe(1);
	},
	120_000,
);

test.skipIf(process.platform === "win32")(
	"a SIGTERM to gbench reaches the app (Windows: Ctrl+C reaches it through the console)",
	async () => {
		const ran = Bun.spawn(
			[
				"bun",
				entry,
				"record",
				"bun",
				"-e",
				"process.on('SIGTERM', () => { console.log('app got SIGTERM'); process.exit(0) }); console.log('ready'); setInterval(() => {}, 1000)",
			],
			{ cwd: project, env, stdout: "pipe", windowsHide: true },
		);
		const reader = ran.stdout.getReader();
		let out = "";
		const until = Date.now() + 30_000;
		// its own line: a refusal says the whole command back, these words in it
		while (!/^ready$/m.test(out) && Date.now() < until)
			out += new TextDecoder().decode((await reader.read()).value);
		ran.kill("SIGTERM");
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			out += new TextDecoder().decode(value);
		}
		expect(out).toMatch(/^app got SIGTERM$/m);
		expect(await ran.exited).toBe(0);
	},
	60_000,
);

test("the env file's loaders are kept, found from its folder (T44), its older hook dropped, ours once; the file only read, the loader named", () => {
	const envFile = join(project, ".env");
	const loader = join(project, "text-import.mjs");
	writeFileSync(loader, "");
	const loaderFlag = `--import "${pathToFileURL(loader).href}"`;
	const before =
		'NODE_OPTIONS=--import=./text-import.mjs --import "file:///C:/old/capture/0.1.0/node/capture.mjs"\n';
	writeFileSync(envFile, before);
	try {
		const ran = gbench([
			"record",
			"bun",
			"-e",
			"console.log('options:', process.env.NODE_OPTIONS)",
		]);
		const options =
			ran.stdout.split("\n").find((line) => line.startsWith("options:")) ?? "";
		expect(options.split(loaderFlag)).toHaveLength(2);
		expect(options.match(/capture\.mjs/g)).toHaveLength(1);
		expect(options).not.toContain("/old/capture/");
		expect(ran.stdout.split("\n")[0]).toContain(`keeps your ${loaderFlag}`);
		expect(readFileSync(envFile, "utf8")).toBe(before);
	} finally {
		rmSync(envFile);
		rmSync(loader);
	}
}, 120_000);

/** The app `pnpm serve` makes: a shell, Node (whose libuv job lets its children break away), a shell, the server. */
function writeAppWithGrandchildServer(): void {
	writeFileSync(
		join(project, "grandchild.cjs"),
		"require('node:http').createServer().listen(0, '127.0.0.1', function () { console.log('grandchild', process.pid, this.address().port) })",
	);
	writeFileSync(
		join(project, "app.cjs"),
		"require('node:child_process').spawn('node grandchild.cjs', { shell: true, stdio: 'inherit', windowsHide: true }); setInterval(() => {}, 1000)",
	);
}

/** Reads the process's output until a line matches; that match. */
async function outputUntil(
	ran: { stdout: ReadableStream<Uint8Array> },
	line: RegExp,
): Promise<{ out: string; match: RegExpExecArray | null }> {
	const reader = ran.stdout.getReader();
	let out = "";
	const until = Date.now() + 30_000;
	while (!line.test(out) && Date.now() < until)
		out += new TextDecoder().decode((await reader.read()).value);
	reader.releaseLock();
	return { out, match: line.exec(out) };
}

/** Whether the server of this pid ended and its port refuses, within 5 s. */
async function serverGoneWithin5s(pid: number, port: number): Promise<boolean> {
	const gone = Date.now() + 5_000;
	while (processIsAlive(pid) && Date.now() < gone) await Bun.sleep(100);
	const answer = await fetch(`http://127.0.0.1:${port}/`).then(
		() => "answered",
		() => "refused",
	);
	return !processIsAlive(pid) && answer === "refused";
}

test("gbench killed alone (taskkill /F on Windows): the app's whole tree ends with it, a grandchild holding a port through two shells and a Node between, its port free within 5 s (T43, T53)", async () => {
	writeAppWithGrandchildServer();
	const ran = Bun.spawn(
		["bun", "--no-env-file", entry, "record", "node", "app.cjs"],
		{ cwd: project, env, stdout: "pipe", windowsHide: true },
	);
	const { out, match } = await outputUntil(ran, /grandchild (\d+) (\d+)/);
	expect(out.split("\n")[0]).not.toContain("outlives a killed record");
	const [grandchild, port] = [Number(match?.[1]), Number(match?.[2])];
	expect(processIsAlive(grandchild)).toBe(true);
	if (process.platform === "win32")
		spawnSync("taskkill", ["/F", "/PID", String(ran.pid)], {
			windowsHide: true,
		});
	else ran.kill();
	await ran.exited;
	expect(await serverGoneWithin5s(grandchild, port)).toBe(true);
}, 60_000);

test.skipIf(process.platform !== "win32")(
	"a Git Bash running gbench record, tree-killed as Claude Code's TaskStop does (taskkill /T /F of the bash): the port free within 5 s (T53)",
	async () => {
		writeAppWithGrandchildServer();
		const ran = Bun.spawn(
			["bash", "-c", `bun --no-env-file '${entry}' record node app.cjs`],
			{ cwd: project, env, stdout: "pipe", windowsHide: true },
		);
		const { match } = await outputUntil(ran, /grandchild (\d+) (\d+)/);
		const [grandchild, port] = [Number(match?.[1]), Number(match?.[2])];
		expect(processIsAlive(grandchild)).toBe(true);
		spawnSync("taskkill", ["/T", "/F", "/PID", String(ran.pid)], {
			windowsHide: true,
		});
		await ran.exited;
		expect(await serverGoneWithin5s(grandchild, port)).toBe(true);
	},
	60_000,
);

test.skipIf(process.platform !== "win32")(
	"its shell killed alone, as Claude Code's TaskStop does on the client's machine (bash → env.exe → cmd → bun, only bash killed): the record and the app's port end within 5 s (T55)",
	async () => {
		writeAppWithGrandchildServer();
		const ran = Bun.spawn(
			[
				"bash",
				"-c",
				`env cmd //c bun --no-env-file '${entry}' record node app.cjs; true`,
			],
			{ cwd: project, env, stdout: "pipe", windowsHide: true },
		);
		const { match } = await outputUntil(ran, /grandchild (\d+) (\d+)/);
		const [grandchild, port] = [Number(match?.[1]), Number(match?.[2])];
		expect(processIsAlive(grandchild)).toBe(true);
		spawnSync("taskkill", ["/F", "/PID", String(ran.pid)], {
			windowsHide: true,
		});
		expect(await serverGoneWithin5s(grandchild, port)).toBe(true);
	},
	60_000,
);

/** A Node server with the hook loaded, as the app of record `recordPid` runs it. */
function hookedServerOf(recordPid: number) {
	return Bun.spawn(
		[
			"node",
			"-e",
			"require('node:http').createServer().listen(0, '127.0.0.1', function () { console.log('server', process.pid, this.address().port) })",
		],
		{
			cwd: project,
			env: {
				...env,
				NODE_OPTIONS: `--import "${pathToFileURL(join(import.meta.dir, "..", "..", "capture", "node", "capture.mjs")).href}"`,
				GBENCH_CAPTURE_DIR: join(home, "lifeline-capture"),
				GBENCH_RECORD_PID: String(recordPid),
			},
			stdout: "pipe",
			stderr: "pipe",
			windowsHide: true,
		},
	);
}

test("without the job: a server of the app stops when its record's lifeline closes, saying why as its last line (T53)", async () => {
	const record = 4_000_001;
	const held = new Set<Socket>();
	const lifeline = createServer((socket) => held.add(socket));
	await new Promise<void>((listening) =>
		lifeline.listen(recordLifelinePath(record), listening),
	);
	const server = hookedServerOf(record);
	const { match } = await outputUntil(server, /server (\d+) (\d+)/);
	const [pid, port] = [Number(match?.[1]), Number(match?.[2])];
	const connected = Date.now() + 5_000;
	while (held.size === 0 && Date.now() < connected) await Bun.sleep(50);
	await Bun.sleep(300);
	expect(processIsAlive(pid)).toBe(true);
	for (const socket of held) socket.destroy();
	lifeline.close();
	expect(await serverGoneWithin5s(pid, port)).toBe(true);
	expect((await new Response(server.stderr).text()).trim()).toBe(
		`gbench record (pid ${record}) ended: this server stops with it`,
	);
}, 30_000);

test("a record pid reused by another process, its lifeline gone: the server stops at once (T53)", async () => {
	// this test's own pid: alive, and no record of it listens
	const server = hookedServerOf(process.pid);
	const { match } = await outputUntil(server, /server (\d+) (\d+)/);
	expect(await serverGoneWithin5s(Number(match?.[1]), Number(match?.[2]))).toBe(
		true,
	);
}, 30_000);

test("doctor names the top of an app tree whose gbench record is gone, with the line that stops it (T43)", () => {
	const before = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = join(home, "orphans-home");
	try {
		const loaded = join(
			process.env.GBENCH_HOME,
			"capture",
			"0.0.0-abc",
			"loaded",
		);
		mkdirSync(loaded, { recursive: true });
		// 11 → 12 → 13 the app of record 99, gone; 14 the app of record 98, alive; 15 a server no record started; 16 a
		// mark of record 97, gone, whose pid a later bash holds now (T55); 17 an older mark with no start
		for (const [pid, mark] of [
			[11, "99 1000"],
			[12, "99 1100"],
			[13, "99 1200"],
			[14, "98 1000"],
			[15, ""],
			[16, "97 1000"],
			[17, "97"],
		] as const)
			writeFileSync(join(loaded, String(pid)), mark);
		const parents = new Map([
			[12, 11],
			[13, 12],
			[11, 4],
		]);
		const probe = {
			listeningPid: () => null,
			parents: () => parents,
			commandLines: (pids: number[]) =>
				new Map(
					pids.map((pid) => [
						pid,
						pid === 16
							? "C:\\Program Files\\Git\\bin\\bash.exe"
							: "node server.mjs",
					]),
				),
			startedAt: (pids: number[]) =>
				new Map(
					pids.map((pid) => [
						pid,
						pid === 16 ? 90_000 : 1_000 + (pid - 11) * 100,
					]),
				),
		};
		const alive = (pid: number) =>
			[4, 11, 12, 13, 14, 15, 16, 17, 98].includes(pid);
		expect(appsOutlivingTheirRecord(probe, alive)).toEqual([
			{ pid: 11, record: 99 },
		]);
		// the reused pid's mark and the unverifiable one are removed, never named again
		expect(existsSync(join(loaded, "16"))).toBe(false);
		expect(existsSync(join(loaded, "17"))).toBe(false);
		expect(existsSync(join(loaded, "11"))).toBe(true);
		expect(outlivedAppLine({ pid: 11, record: 99 }, true)).toBe(
			"app pid 11 outlived its gbench record (pid 99): stop it with taskkill /PID 11 /T /F",
		);
		expect(outlivedAppLine({ pid: 11, record: 99 }, false)).toEndWith(
			"kill -- -11",
		);
	} finally {
		if (before === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = before;
	}
});

test("gbench record killed hard: recording stays on until record off (T116a, was T96 #10's watch)", async () => {
	const ran = Bun.spawn(
		[
			"bun",
			"--no-env-file",
			entry,
			"record",
			"node",
			"-e",
			"setInterval(() => {}, 1000)",
		],
		{ cwd: project, env, stdout: "pipe", windowsHide: true },
	);
	await outputUntil(ran, /^app pid \d+/m);
	expect(gbench(["record"]).stdout).toContain("recording on for app");
	if (process.platform === "win32")
		spawnSync("taskkill", ["/F", "/PID", String(ran.pid)], {
			windowsHide: true,
		});
	else ran.kill("SIGKILL");
	await ran.exited;
	// past the instance's watch, which turned it off before
	await Bun.sleep(3_000);
	expect(gbench(["record"]).stdout).toContain("recording on for app");
	expect(gbench(["record", "off"]).stdout).toContain("recording: off");
}, 60_000);

test("the run ending in a throw leaves recording on, as any end of the app (T116a)", async () => {
	const before = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = join(home, "finally-home");
	const asked: string[][] = [];
	let isOn = false;
	try {
		const answer = recordAppAnswer(
			{
				folder: project,
				address: "record",
				command: ["node", "-e", ""],
			},
			async (args) => {
				asked.push(args);
				if (args[0] === "on") isOn = true;
				if (args[0] === "off") isOn = false;
				return {
					kind: "record",
					address: "record",
					text: "",
					data: { recording: { on: isOn } },
					truncated: false,
					next: [],
					exit: 0,
				};
			},
			(line) => {
				if (line.startsWith("app pid")) throw new Error("said nothing");
			},
		);
		await expect(answer).rejects.toThrow("said nothing");
		expect(asked.map((each) => each[0])).not.toContain("off");
		expect(isOn).toBe(true);
	} finally {
		if (before === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = before;
	}
}, 30_000);

test("a lifeline path another program holds is refused, said clearly, never run beside (T96 #10)", async () => {
	const path =
		process.platform === "win32"
			? `\\\\.\\pipe\\gbench-record-squat-${process.pid}`
			: join(home, "squatted.sock");
	const squatter = createServer();
	if (process.platform === "win32")
		// loopback-guard: a named pipe, no interface at all
		await new Promise<void>((listening) => squatter.listen(path, listening));
	// elsewhere a folder holds the path: not a socket this record can remove
	else mkdirSync(join(path, "inside"), { recursive: true });
	const held = holdsLifelineForAppServers(path);
	await expect(held).rejects.toBeInstanceOf(LifelineSquatted);
	await expect(held).rejects.toThrow("is held by another program");
	squatter.close();
});

test.skipIf(process.platform !== "win32")(
	"through cmd.exe each word reaches the app as typed, % and ! included, the first word too, a batch file's as well (T96)",
	() => {
		const words = ["%OS%", "a!b", "100%", "x y", 'q"z', "a&b", "c^d", "(e)"];
		const shimFolder = join(home, "shim & %OS% dir");
		mkdirSync(shimFolder, { recursive: true });
		const shim = join(shimFolder, "argv.cmd");
		writeFileSync(
			shim,
			'@node -e "console.log(JSON.stringify(process.argv.slice(1)))" %*\r\n',
		);
		const show = "console.log(JSON.stringify(process.argv.slice(1)))";
		for (const command of [
			["node", "-e", show, ...words],
			[shim, ...words],
		]) {
			const [file, args] = cmdExeWords(command);
			const ran = spawnSync(file, args, {
				shell: true,
				encoding: "utf8",
				windowsHide: true,
				env: { ...process.env, OS: "Windows_NT" },
			});
			expect(ran.stderr).toBe("");
			expect(JSON.parse(ran.stdout)).toEqual(words);
		}
	},
	30_000,
);

/** A stand-in for a Python, which ends with exit code 7: no Python needed on this machine. */
function writePythonStandIn(folder: string): string {
	const isWindows = process.platform === "win32";
	mkdirSync(folder, { recursive: true });
	const program = join(folder, isWindows ? "python.cmd" : "python");
	writeFileSync(program, isWindows ? "@exit /b 7\r\n" : "#!/bin/sh\nexit 7\n", {
		mode: 0o755,
	});
	return program;
}

const NOTHING_CAPTURED =
	"nothing of it was captured: no process it ran loaded the hook, which loads in Node apps; for a Python app: gbench capture on --dry-run";

test("F13: a Python app is said at its start as captured by nothing, with what would capture it; it runs, its exit code its own", () => {
	const python = writePythonStandIn(join(home, "machine-python"));
	const ran = gbench(["record", python, "app.py"]);
	const firstLine = ran.stdout.split("\n")[0];
	expect(firstLine).toMatch(
		/^app pid \d+ · Python: the capture hook isn't loaded in Python apps, nothing of it will be captured; what would load it: gbench capture on --dry-run · cases recorded: intake 0$/,
	);
	expect(ran.stdout).toContain(`app exited with code 7 · `);
	expect(ran.stdout).toContain(`\n${NOTHING_CAPTURED}\n`);
	expect(ran.status).toBe(1);
}, 60_000);

test("F13: a Python environment where gbench capture on wrote the hook is not said as captured by nothing", () => {
	const environment = join(home, "hooked-python");
	const isWindows = process.platform === "win32";
	const sitePackages = isWindows
		? join(environment, "Lib", "site-packages")
		: join(environment, "lib", "python3.12", "site-packages");
	mkdirSync(sitePackages, { recursive: true });
	writeFileSync(join(environment, "pyvenv.cfg"), "");
	writeFileSync(join(sitePackages, "graph_bench_capture.pth"), "");
	const { stdout } = gbench([
		"record",
		writePythonStandIn(join(environment, isWindows ? "Scripts" : "bin")),
	]);
	expect(stdout.split("\n")[0]).toContain(
		" · Python, with the hook gbench capture on wrote · store capture off (it runs in Node) · ",
	);
	expect(stdout).not.toContain("captured");
}, 60_000);

test("F13: a command that hides what it runs is told at its end, where no process of it loaded the hook; a Node app never", () => {
	const hidden = gbench(["record", "bun", "-e", ""]).stdout;
	expect(hidden.split("\n")[0]).toContain(" · store capture ");
	expect(hidden).toContain(`\n${NOTHING_CAPTURED}\n`);
	const node = gbench(["record", "node", "-e", ""]).stdout;
	expect(node).toContain("app exited with code 0");
	expect(node).not.toContain("captured");
}, 60_000);

test("F13: only a mark left since the app started, by its record or by a hook that names none, says a hook was loaded", () => {
	const before = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = join(home, "marks-home");
	try {
		expect(hasLoadedHookSince(99, 0)).toBe(false);
		const marks = join(home, "marks-home", "capture", "0.0.0-abc", "loaded");
		mkdirSync(marks, { recursive: true });
		const mark = join(marks, "11");
		writeFileSync(mark, "98 1000 folder");
		expect(hasLoadedHookSince(99, 0)).toBe(false);
		expect(hasLoadedHookSince(98, 0)).toBe(true);
		expect(hasLoadedHookSince(98, Date.now() + 60_000)).toBe(false);
		// the Python hook's
		writeFileSync(mark, "");
		expect(hasLoadedHookSince(99, 0)).toBe(true);
	} finally {
		if (before === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = before;
	}
});
