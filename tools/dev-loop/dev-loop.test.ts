import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	InstanceSending,
	notEndedWords,
} from "../../apps/gbench/src/instance/busy-instance";
import { freeLoopbackPort } from "../../apps/gbench/src/lib/free-port";
import {
	devHome,
	leftSendingWhy,
	liveInstances,
	notBackWhy,
	readState,
	restartedOn,
	shims,
	writeState,
} from "./dev-loop";

/** The test run's own scratch home (the preload's), put back after a test that named another (C3-1). */
const homeBefore = process.env.GBENCH_HOME;
function putBackHome() {
	if (homeBefore === undefined) delete process.env.GBENCH_HOME;
	else process.env.GBENCH_HOME = homeBefore;
}

test("shims run the gbench entry with all arguments; state round-trips", () => {
	const s = shims(join("x", "src"), "abc123");
	expect(s["gbench-dev.cmd"]).toContain('main.ts" %*');
	expect(s["gbench-dev.cmd"]).toContain("set GBENCH_BUILD=abc123");
	expect(s["gbench-dev.ps1"]).toContain("@($args");
	expect(s["gbench-dev"]).toContain("GBENCH_BUILD=abc123 exec bun");
	expect(s["gbench-dev"]).toContain('main.ts" "$@"');
	// the project's .env is its server's, never gbench's
	for (const text of Object.values(s))
		expect(text).toMatch(/bun --no-env-file ".*main\.ts"/);
	const home = mkdtempSync(join(tmpdir(), "dev-loop-"));
	mkdirSync(devHome(home), { recursive: true });
	expect(readState(home)).toBeUndefined();
	writeState(home, { ref: "origin/main", sha: "abc" });
	expect(readState(home)).toEqual({ ref: "origin/main", sha: "abc" });
	expect(readFileSync(join(devHome(home), "state.json"), "utf8")).toContain(
		"abc",
	);
});

test("a pid the system gave to another program is no bench: nothing is started for it", async () => {
	const home = mkdtempSync(join(tmpdir(), "dev-loop-reused-"));
	mkdirSync(join(home, "instances"), { recursive: true });
	const record = join(home, "instances", "0123456789abcdef.json");
	// this test's own process: alive, and no bench of that folder
	writeFileSync(
		record,
		JSON.stringify({ folder: home, port: 1, secret: "s", pid: process.pid }),
	);
	expect(liveInstances(home)).toEqual([]);
	expect(await restartedOn(home, "no-such-main.ts", "b")).toEqual([]);
});

test("an instance of an older dev build is started again on the new one, same port; one of the same build is left", async () => {
	const home = mkdtempSync(join(tmpdir(), "dev-loop-home-"));
	const project = mkdtempSync(join(tmpdir(), "dev-loop-project-"));
	const main = join(
		import.meta.dir,
		"..",
		"..",
		"apps",
		"gbench",
		"src",
		"main.ts",
	);
	const env: Record<string, string | undefined> = {
		...process.env,
		GBENCH_HOME: home,
		GBENCH_NO_HUB: "1",
	};
	delete env.GBENCH_ANTHROPIC_API_KEY;
	delete env.ANTHROPIC_API_KEY;
	const gbench = (build: string, ...args: string[]) =>
		spawnSync("bun", [main, ...args], {
			cwd: project,
			env: { ...env, GBENCH_BUILD: build },
			encoding: "utf8",
			windowsHide: true,
		});
	expect(gbench("old000000000", "record").status).toBe(0);
	const [file = ""] = readdirSync(join(home, "instances")).filter((name) =>
		name.endsWith(".json"),
	);
	const record = () =>
		JSON.parse(readFileSync(join(home, "instances", file), "utf8"));
	const before = record();
	const buildOf = async () =>
		(
			await (
				await fetch(`http://127.0.0.1:${record().port}/_instance/ping`, {
					headers: { authorization: `Bearer ${record().secret}` },
				})
			).json()
		).build;
	expect(await buildOf()).toBe("old000000000");
	process.env.GBENCH_HOME = home;
	try {
		expect(await restartedOn(home, main, "new000000000")).toEqual([
			before.folder,
		]);
		expect(await buildOf()).toBe("new000000000");
		expect(record().port).toBe(before.port);
		expect(record().pid).not.toBe(before.pid);
		// the same build again: nothing to do
		expect(await restartedOn(home, main, "new000000000")).toEqual([]);
	} finally {
		putBackHome();
		gbench("new000000000", "--stop");
	}
}, 60_000);

test("an index of an older build is replaced on its port: it opens an ended project on the new build, not its own", async () => {
	const home = mkdtempSync(join(tmpdir(), "dev-loop-hub-"));
	const main = join(
		import.meta.dir,
		"..",
		"..",
		"apps",
		"gbench",
		"src",
		"main.ts",
	);
	const port = freeLoopbackPort();
	const env: Record<string, string | undefined> = {
		...process.env,
		GBENCH_HOME: home,
	};
	const launch = (build: string) =>
		spawnSync("bun", [main, "__launch", "__serve-hub", String(port)], {
			env: { ...env, GBENCH_BUILD: build },
			windowsHide: true,
		});
	const buildOf = async () => {
		for (let tries = 0; tries < 40; tries++) {
			const ping = await fetch(`http://127.0.0.1:${port}/_hub/ping`)
				.then((answer) => answer.json())
				.catch(() => undefined);
			if (ping) return ping.build;
			await Bun.sleep(250);
		}
		return undefined;
	};
	launch("old000000000");
	expect(await buildOf()).toBe("old000000000");
	process.env.GBENCH_HOME = home;
	try {
		expect(await restartedOn(home, main, "new000000000")).toEqual([
			"the index",
		]);
		expect(await buildOf()).toBe("new000000000");
		expect(await restartedOn(home, main, "new000000000")).toEqual([]);
	} finally {
		putBackHome();
		await fetch(`http://127.0.0.1:${port}/_hub/stop`, {
			method: "POST",
			headers: { "content-type": "application/json" },
		}).catch(() => undefined);
	}
}, 60_000);

test("an instance that was running before the source changed and died after is started again; one already stopped is left", async () => {
	const home = mkdtempSync(join(tmpdir(), "dev-loop-dead-"));
	const project = mkdtempSync(join(tmpdir(), "dev-loop-dead-project-"));
	const main = join(
		import.meta.dir,
		"..",
		"..",
		"apps",
		"gbench",
		"src",
		"main.ts",
	);
	const env: Record<string, string | undefined> = {
		...process.env,
		GBENCH_HOME: home,
		GBENCH_NO_HUB: "1",
	};
	delete env.GBENCH_ANTHROPIC_API_KEY;
	delete env.ANTHROPIC_API_KEY;
	const gbench = (build: string, ...args: string[]) =>
		spawnSync("bun", [main, ...args], {
			cwd: project,
			env: { ...env, GBENCH_BUILD: build },
			encoding: "utf8",
			windowsHide: true,
		});
	expect(gbench("old000000000", "record").status).toBe(0);
	const running = liveInstances(home);
	expect(running).toHaveLength(1);
	const { pid } = JSON.parse(readFileSync(running[0] as string, "utf8"));
	process.kill(pid);
	await Bun.sleep(500);
	process.env.GBENCH_HOME = home;
	try {
		// read after it died: nothing lives, nothing is started
		expect(liveInstances(home)).toEqual([]);
		const [back = ""] = await restartedOn(home, main, "new000000000", running);
		expect(back).not.toContain("did not come back");
	} finally {
		putBackHome();
		gbench("new000000000", "--stop");
	}
}, 60_000);

test("an instance with a line under way is left on its build: the CLI's refusal is said with its checkouts, nothing cut", () => {
	const refusal = new InstanceSending(["C:/work/app"]).message;
	expect(leftSendingWhy(`recording on\ngbench: ${refusal}\n`)).toBe(
		`gbench: ${refusal}`,
	);
	expect(leftSendingWhy("recording on\n")).toBeUndefined();
});

test("one that did not come back says why, from what the CLI said; never the record's secret", () => {
	const awaited = {
		build: "abc",
		waitMs: 15_000,
		secret: "s3cret",
		previousBuild: "old",
	};
	const failed = {
		status: 1,
		stdout: "recording on\n",
		stderr: "gbench: port held by s3cret\n\n",
	};
	expect(notBackWhy(failed, awaited)).toBe(
		"did not come back: exit 1 · gbench: port held by …",
	);
	// only stdout said something: its last line
	expect(
		notBackWhy({ status: 2, stdout: "a\nlast words\n", stderr: "" }, awaited),
	).toBe("did not come back: exit 2 · last words");
	expect(notBackWhy({ status: 0, stdout: "ok\n", stderr: "" }, awaited)).toBe(
		"did not come back: no answer on abc within 15 s",
	);
	expect(
		notBackWhy(
			{
				status: null,
				stdout: "",
				stderr: "",
				error: new Error("spawn bun ENOENT"),
			},
			awaited,
		),
	).toBe("did not come back: spawn bun ENOENT");
});

test("one whose previous instance would not stop says so, with its pid, its build and what to do next", () => {
	const refusal = notEndedWords({ pid: 4242, reason: "its tree did not end" });
	const refused = { status: 1, stdout: "", stderr: `gbench: ${refusal}\n` };
	expect(
		notBackWhy(refused, {
			build: "abc",
			waitMs: 15_000,
			secret: "x",
			previousBuild: "old000000000",
		}),
	).toBe(
		"the previous instance would not stop: pid 4242 on build old000000000 · its tree did not end; end that process yourself",
	);
	// one that did not answer: its build unknown
	expect(
		notBackWhy(refused, { build: "abc", waitMs: 15_000, secret: "x" }),
	).toBe(
		"the previous instance would not stop: pid 4242 on build unknown · its tree did not end; end that process yourself",
	);
});

test("an instance whose CLI failed is said with the CLI's exit and last line", async () => {
	const home = mkdtempSync(join(tmpdir(), "dev-loop-failed-"));
	mkdirSync(join(home, "instances"), { recursive: true });
	const record = join(home, "instances", "0123456789abcdef.json");
	const port = freeLoopbackPort();
	writeFileSync(
		record,
		JSON.stringify({
			folder: home,
			checkout: home,
			port,
			secret: "s3cret",
			pid: process.pid,
		}),
	);
	const failing = join(home, "failing.ts");
	writeFileSync(
		failing,
		'console.error("gbench: cannot start, s3cret"); process.exit(3);\n',
	);
	expect(await restartedOn(home, failing, "b", [record], 300)).toEqual([
		`not started again: ${home} (did not come back: exit 3 · gbench: cannot start, …)`,
	]);
	const silent = join(home, "silent.ts");
	writeFileSync(silent, "process.exit(0);\n");
	expect(await restartedOn(home, silent, "b", [record], 300)).toEqual([
		`not started again: ${home} (did not come back: no answer on b within 0.3 s)`,
	]);
}, 30_000);
