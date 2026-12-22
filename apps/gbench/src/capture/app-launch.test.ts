// `gbench record <app command…>` (CLI decision 1) through the real CLI and instance, under a scratch home: the app's
// output, exit code and environment (the hook loaded, this checkout's capture folder), recording on only while it runs,
// the person's yes asked first, refused under NODE_ENV=production, and from Windows PowerShell as from sh.
import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { processIsAlive } from "../lib/process-alive";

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

test("the app runs with the hook, its flags untouched, its output and exit code passed through; recording on only meanwhile", () => {
	const asked = gbench(["record", ...APP]);
	expect(asked.status).toBe(2);
	expect(asked.stdout).toContain("gbench record --ok '<their words>' bun -e");
	const ran = gbench(["record", "--ok", "yes, record it", "--", ...APP]);
	const lines = ran.stdout.split("\n");
	expect(lines[0]).toMatch(
		/^app pid \d+ · Node v\d+.* · store capture .* · kept: intake 0$/,
	);
	const said = lines.find((line) => line.startsWith("app says")) ?? "";
	expect(said).toContain("--port 8080");
	expect(said).toContain(join("capture"));
	expect(said).toMatch(/--import "file:\/\/.*capture\.mjs"/);
	expect(ran.stdout).toContain("app exited with code 3 · recording off again");
	expect(ran.status).toBe(1);
	expect(gbench(["record"]).stdout).toContain("recording: off");
}, 120_000);

test("refused under NODE_ENV=production, nothing started", () => {
	const ran = gbench(["record", "--ok", "yes", ...APP], {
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
				`bun '${entry}' record --ok 'yes' bun -e "console.log('ps app'); process.exit(5)"; exit $LASTEXITCODE`,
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
				"--ok",
				"yes",
				"bun",
				"-e",
				"process.on('SIGTERM', () => { console.log('app got SIGTERM'); process.exit(0) }); console.log('ready'); setInterval(() => {}, 1000)",
			],
			{ cwd: project, env, stdout: "pipe", windowsHide: true },
		);
		const reader = ran.stdout.getReader();
		let out = "";
		const until = Date.now() + 30_000;
		while (!out.includes("ready") && Date.now() < until)
			out += new TextDecoder().decode((await reader.read()).value);
		ran.kill("SIGTERM");
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			out += new TextDecoder().decode(value);
		}
		expect(out).toContain("app got SIGTERM");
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
			"--ok",
			"yes",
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

test("gbench killed: the app's whole tree ends with it (a kill-on-close job on Windows, its process group elsewhere)", async () => {
	const ran = Bun.spawn(
		[
			"bun",
			"--no-env-file",
			entry,
			"record",
			"--ok",
			"yes",
			"bun",
			"-e",
			"const inner = Bun.spawn(['bun', '-e', 'setInterval(() => {}, 1000)'], { windowsHide: true }); console.log('grandchild', inner.pid); setInterval(() => {}, 1000)",
		],
		{ cwd: project, env, stdout: "pipe", windowsHide: true },
	);
	const reader = ran.stdout.getReader();
	let out = "";
	const until = Date.now() + 30_000;
	while (!/grandchild \d+/.test(out) && Date.now() < until)
		out += new TextDecoder().decode((await reader.read()).value);
	const grandchild = Number(/grandchild (\d+)/.exec(out)?.[1]);
	expect(processIsAlive(grandchild)).toBe(true);
	ran.kill();
	await ran.exited;
	const gone = Date.now() + 10_000;
	while (processIsAlive(grandchild) && Date.now() < gone) await Bun.sleep(100);
	expect(processIsAlive(grandchild)).toBe(false);
	reader.releaseLock();
}, 60_000);
