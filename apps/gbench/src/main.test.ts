// A flag typed as a verb is pointed to its flag (v3-F8).
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
// RELEASING.md: a release bumps only the root package.json's version
import rootPackage from "../../../package.json" with { type: "json" };
import { Instance } from "./instance";
import { devServer } from "./instance/fixtures/dev-server-process";
import { scratchRepository } from "./lib/git-fixture";
import { NO_ENV_FILE } from "./lib/self-command";
import { Records } from "./records";

const ONE_SERVER = join(
	import.meta.dir,
	"..",
	"..",
	"..",
	"examples",
	"js-graph",
);

function gbench(...typed: string[]) {
	return Bun.spawnSync(["bun", `${import.meta.dir}/main.ts`, ...typed], {
		windowsHide: true,
	});
}

test("stop typed as a verb points to --stop", () => {
	const run = gbench("stop");
	expect(run.exitCode).toBe(2);
	expect(run.stdout.toString()).toContain("next: gbench --stop");
});

test("--version and -v print gbench's version, in text and --json", () => {
	for (const flag of ["--version", "-v"]) {
		const text = gbench(flag);
		expect(text.exitCode).toBe(0);
		expect(text.stdout.toString()).toContain(`gbench ${rootPackage.version}`);
		const asJson = gbench(flag, "--json");
		expect(asJson.exitCode).toBe(0);
		expect(JSON.parse(asJson.stdout.toString())).toMatchObject({
			kind: "version",
			data: { version: rootPackage.version },
			next: [],
		});
	}
});

test("run-config#1254: stdin is read once; two - sources in one command are refused, exit 2", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-stdin-"));
	const run = Bun.spawnSync(
		[
			"bun",
			// a developer's own examples/js-graph/.env would be refused, read by bun (T104)
			NO_ENV_FILE,
			`${import.meta.dir}/main.ts`,
			"run",
			"g",
			"--input",
			"-",
			"--config-file",
			"-",
		],
		{
			windowsHide: true,
			// one server's folder: this repository's root serves several, and is refused (T68c)
			cwd: ONE_SERVER,
			env: { ...process.env, GBENCH_HOME: home, GBENCH_NO_HUB: "1" },
		},
	);
	expect(run.exitCode).toBe(2);
	expect(run.stdout.toString()).toContain("stdin (-) can be read once");
});

test("from-request#1255: --from-request - counts as a stdin reader", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-stdin-"));
	const run = Bun.spawnSync(
		[
			"bun",
			// a developer's own examples/js-graph/.env would be refused, read by bun (T104)
			NO_ENV_FILE,
			`${import.meta.dir}/main.ts`,
			"lab",
			"-",
			"--from-request",
			"-",
			"--as",
			"app",
		],
		{
			windowsHide: true,
			// one server's folder: this repository's root serves several, and is refused (T68c)
			cwd: ONE_SERVER,
			env: { ...process.env, GBENCH_HOME: home, GBENCH_NO_HUB: "1" },
		},
	);
	expect(run.exitCode).toBe(2);
	expect(run.stdout.toString()).toContain(
		"stdin (-) can be read once; given to --from-request",
	);
});

test("an answer of the command's own names the project as its page does: by its repository, from a worktree too", () => {
	const { main, worktree } = scratchRepository();
	const draft = worktree("draft-fixtures");
	for (const folder of [main, draft]) {
		const run = Bun.spawnSync(
			["bun", `${import.meta.dir}/main.ts`, "no-such-verb", "--json"],
			{ cwd: folder, windowsHide: true },
		);
		expect(run.exitCode).toBe(2);
		expect(JSON.parse(run.stdout.toString()).address).toBe("gbench://app");
	}
});

test("T73: a line lacking the person's yes is refused before any instance starts", () => {
	const { main } = scratchRepository();
	const home = mkdtempSync(join(tmpdir(), "gbench-ok-"));
	for (const [typed, said] of [
		[["purge", "--all"], "it is the person's to ask for"],
		[["budget", "5"], "a budget is the person's"],
	] as const) {
		const run = Bun.spawnSync(
			["bun", `${import.meta.dir}/main.ts`, ...typed, "--json"],
			{
				cwd: main,
				windowsHide: true,
				env: {
					...process.env,
					GBENCH_HOME: home,
					GBENCH_NO_HUB: "1",
					GBENCH_NO_DISCOVER: "1",
				},
			},
		);
		expect(run.exitCode).toBe(2);
		expect(JSON.parse(run.stdout.toString()).data.refused).toContain(said);
	}
	expect(existsSync(join(home, "instances"))).toBe(false);
});

test("T99: doctor --url at a root of several servers runs in the folder that url's running server serves; else one cd line per server", async () => {
	const { main } = scratchRepository();
	for (const server of ["packages/graph", "packages/review"]) {
		mkdirSync(join(main, server), { recursive: true });
		writeFileSync(
			join(main, server, "langgraph.json"),
			JSON.stringify({ graphs: { agent: "./graph.ts:graph" } }),
		);
	}
	const server = await devServer(join(main, "packages/review"));
	const doctorAtRoot = (env: Record<string, string>) =>
		Bun.spawnSync(
			[
				"bun",
				`${import.meta.dir}/main.ts`,
				"doctor",
				"--url",
				server.url,
				"--json",
			],
			{
				cwd: main,
				windowsHide: true,
				env: {
					...process.env,
					GBENCH_HOME: mkdtempSync(join(tmpdir(), "gbench-doctor-")),
					GBENCH_NO_HUB: "1",
					...env,
				},
			},
		);
	try {
		const served = JSON.parse(
			// discovery on, whatever the suite was started with (CI sets GBENCH_NO_DISCOVER)
			doctorAtRoot({ GBENCH_NO_DISCOVER: "" }).stdout.toString(),
		);
		expect(served.kind).toBe("doctor");
		// the review server's own langgraph.json, which serves at that url
		expect(served.data.langgraphConfig).toMatchObject({
			configFile: join(main, "packages", "review", "langgraph.json"),
			servedAt: server.url,
		});
		const unknown = doctorAtRoot({ GBENCH_NO_DISCOVER: "1" });
		expect(unknown.exitCode).toBe(2);
		expect(JSON.parse(unknown.stdout.toString()).next).toEqual([
			`cd packages/graph; gbench doctor --url ${server.url} --json`,
			`cd packages/review; gbench doctor --url ${server.url} --json`,
		]);
	} finally {
		await server.stop();
	}
}, 60_000);

test("what a command printed is kept as the agent saw it, a help text and a mistyped one too, for a project that has records only", () => {
	const { main: folder } = scratchRepository();
	const home = mkdtempSync(join(tmpdir(), "gbench-home-"));
	let by: string | undefined;
	const typed = (...words: string[]) =>
		Bun.spawnSync(
			["bun", NO_ENV_FILE, `${import.meta.dir}/main.ts`, ...words],
			{
				cwd: folder,
				env: {
					...process.env,
					GBENCH_HOME: home,
					GBENCH_NO_HUB: "1",
					GBENCH_PANEL: by,
				},
				windowsHide: true,
			},
		);
	const recordsFolder = join(
		home,
		"projects",
		basename(Records.recordsFolderOf(folder)),
	);
	typed("show", "--help");
	expect(existsSync(recordsFolder)).toBe(false);
	mkdirSync(recordsFolder, { recursive: true });
	const help = typed("show", "--help");
	const wrong = typed("shwo");
	const refused = typed("judge");
	by = "its place";
	typed("show", "--help");
	const [first, second, third, fourth] = Records.keptCommands(recordsFolder);
	// who ran it: the judging panel's are told from the agent's, who is handed no file to judge
	expect(refused.exitCode).toBe(2);
	expect(third?.output).toContain("only the judging panel is handed files");
	expect([first?.by, third?.by, fourth?.by]).toEqual([
		undefined,
		undefined,
		"panel",
	]);
	expect(first).toMatchObject({
		command: "gbench show --help",
		exit: 0,
		isAct: false,
		output: help.stdout.toString().trimEnd(),
	});
	expect(second).toMatchObject({
		command: "gbench shwo",
		exit: 2,
		output: wrong.stdout.toString().trimEnd(),
	});
}, 30_000);

test("who asks a bench on its own never starts one: undefined where none is up", async () => {
	const { main: folder } = scratchRepository();
	const asked = await Instance.callIfUp(folder, "judge", {
		verb: "judge",
		args: [],
		flags: {},
		folder,
	});
	expect(asked).toBeUndefined();
	expect(Instance.isUp(folder)).toBe(false);
});
