// C1 checklist step 2: `record -- <serve>` turns recording on; after the app ends recording stays on, said
// "(no hooked app running)"; a restart is the same line; `record off` turns it off. The JS example copied into the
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
		: "step 2: recording on under the app, on after it ended and over its restart, off by record off",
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
		const record = () => {
			const started = spawn(
				"bun",
				["--no-env-file", mainScript, "record", "--", ...serve],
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
		const first = record();
		await until("the app under record", answers);
		expect((await gbench("record")).out).toMatch(/^recording on /m);
		stopTree(first);
		await until("the app ended", async () => !(await answers()));
		const after = await gbench("record");
		expect(after.out).toMatch(/^recording on /m);
		expect(after.out).toContain("(no hooked app running)");
		const again = record();
		await until("the app restarted under record", answers);
		expect((await gbench("record")).out).not.toContain(
			"(no hooked app running)",
		);
		stopTree(again);
		await until("the app ended again", async () => !(await answers()));
		expect((await gbench("record", "off")).code).toBe(0);
		const off = await gbench("record");
		expect(off.out).toMatch(/^recording: off/m);
	},
	STEP_LIMIT_MS,
);
