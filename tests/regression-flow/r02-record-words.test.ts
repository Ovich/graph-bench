// C1 checklist step 2: `record --ok '<words>' -- <serve>`: the words shown; after the app ends recording stays on, said
// "(no hooked app running)"; a restart needs no new yes; `record off` withdraws the words. The JS example copied into the
// session's folder, its node_modules linked, served on the stand-in ($0) at a free port; each record stopped by its tree.
import { afterAll, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
	mainScript,
	regressionSession,
	STEP_LIMIT_MS,
} from "./regression-session";

const example = resolve(import.meta.dir, "../../examples/js-graph");
const standIn = process.env.GBENCH_STUB;
const skipped = !standIn
	? "GBENCH_STUB unset"
	: existsSync(join(example, "node_modules"))
		? undefined
		: "examples/js-graph not installed (yarn)";
const session = regressionSession();
const records: number[] = [];
/** A record's whole tree: the app's server it started included. */
const stopTree = (pid: number) => {
	if (process.platform === "win32")
		spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
			windowsHide: true,
		});
	else
		try {
			process.kill(-pid, "SIGKILL");
		} catch {
			// the group is gone already
		}
};
afterAll(async () => {
	for (const pid of records) stopTree(pid);
	await session.stop();
}, STEP_LIMIT_MS);

const WORDS = "yes, record my js app for the regression walk";

async function until(what: string, check: () => Promise<boolean>) {
	const deadline = Date.now() + 150_000;
	while (!(await check())) {
		if (Date.now() > deadline) throw new Error(`${what}: not in time`);
		await Bun.sleep(500);
	}
}

test.skipIf(skipped !== undefined)(
	skipped
		? `step 2: skipped, ${skipped}`
		: "step 2: the record's words, kept after the app, a restart with no new yes, withdrawn by record off",
	async () => {
		const { folder, gbench } = session;
		for (const each of [
			"src",
			"langgraph.json",
			"package.json",
			"tsconfig.json",
		])
			cpSync(join(example, each), join(folder, each), { recursive: true });
		symlinkSync(
			join(example, "node_modules"),
			join(folder, "node_modules"),
			"junction",
		);
		writeFileSync(
			join(folder, ".env"),
			`ANTHROPIC_BASE_URL=${standIn}\nANTHROPIC_API_KEY=stub-not-a-key\nLANGSMITH_TRACING=false\n`,
		);
		const free = Bun.listen({
			hostname: "127.0.0.1",
			port: 0,
			socket: { data() {} },
		});
		const { port } = free;
		free.stop(true);
		const serve = [
			"npx",
			"-y",
			"@langchain/langgraph-cli",
			"dev",
			"--no-browser",
			"--no-reload",
			"--host",
			"127.0.0.1",
			"--port",
			String(port),
		];
		const { NODE_OPTIONS: _shells, ...env } = session.env;
		const record = (...head: string[]) => {
			const started = spawn(
				"bun",
				["--no-env-file", mainScript, "record", ...head, "--", ...serve],
				{
					cwd: folder,
					env,
					stdio: "ignore",
					windowsHide: true,
					detached: process.platform !== "win32",
				},
			);
			if (started.pid) records.push(started.pid);
			return started.pid as number;
		};
		const answers = () =>
			fetch(`http://127.0.0.1:${port}/ok`).then(
				({ ok }) => ok,
				() => false,
			);
		const first = record("--ok", WORDS);
		await until("the app under record", answers);
		expect((await gbench("record")).out).toContain(WORDS);
		stopTree(first);
		await until("the app ended", async () => !(await answers()));
		const after = await gbench("record");
		expect(after.out).toMatch(/^recording on /m);
		expect(after.out).toContain(WORDS);
		expect(after.out).toContain("(no hooked app running)");
		// a restart: no new yes asked
		const again = record();
		await until("the app restarted under record, no --ok", answers);
		expect((await gbench("record")).out).not.toContain(
			"(no hooked app running)",
		);
		stopTree(again);
		await until("the app ended again", async () => !(await answers()));
		expect((await gbench("record", "off")).code).toBe(0);
		const off = await gbench("record");
		expect(off.out).toMatch(/^recording: off/m);
		expect(off.out).not.toContain(WORDS);
	},
	STEP_LIMIT_MS,
);
