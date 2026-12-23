// US7 (store-capture §3a, §5, tests 15, 17d, 17e; T23): a served graph's run, the hook loaded into its server, is one run
// of its graph (origin server) and one of the graph nested in it, its call priced once; the pool's tags program run once
// per entry, a duplicate adding none; bare gbench says its version first. The JS example copied into the session's
// folder, its node_modules linked, served on the stand-in ($0, GBENCH_STUB) at a free port, stopped by its PID.
import { afterAll, expect, test } from "bun:test";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	readFileSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { capSet, FLOW_TEST_LIMIT_MS, gbenchSession } from "./gbench-session";

const example = resolve(import.meta.dir, "../../examples/js-graph");
const standIn = process.env.GBENCH_STUB;
const skipped = !standIn
	? "GBENCH_STUB unset"
	: existsSync(join(example, "node_modules"))
		? undefined
		: "examples/js-graph not installed (yarn)";
const session = gbenchSession();
let server: ChildProcess | undefined;
afterAll(async () => {
	await session.stop();
	// npx starts the server below it: the whole tree stopped by the PID this started (on POSIX, its process group)
	if (!server?.pid) return;
	if (process.platform === "win32")
		spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], {
			windowsHide: true,
		});
	else
		try {
			process.kill(-server.pid, "SIGKILL");
		} catch {
			// the group is gone already
		}
});

/** The example as the session folder's project, its model on the stand-in, with a tags program that counts its calls. */
function exampleProject(standIn: string): string {
	const { folder } = session;
	for (const each of ["src", "langgraph.json", "package.json", "tsconfig.json"])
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
	const tagged = join(folder, "tagged.txt");
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ tags: "./case-tags.mjs" }),
	);
	writeFileSync(
		join(folder, "case-tags.mjs"),
		`import { appendFileSync } from "node:fs";\nexport default ({ input }) => { appendFileSync(${JSON.stringify(tagged)}, "x"); return ["user:" + input.userId]; };\n`,
	);
	return tagged;
}

async function until(
	what: string,
	limitMs: number,
	check: () => Promise<boolean>,
) {
	const deadline = Date.now() + limitMs;
	while (!(await check())) {
		if (Date.now() > deadline)
			throw new Error(`${what}: not after ${limitMs / 1000} s`);
		await Bun.sleep(500);
	}
}

test.skipIf(skipped !== undefined)(
	skipped
		? `US7: skipped, ${skipped}`
		: "US7 intake_js served with the hook: one server run and its nested run, priced once, tagged once per entry",
	async () => {
		const tagged = exampleProject(standIn ?? "");
		const captured = await session.gbench("capture", "on", "--ok", "yes");
		expect({ code: captured.code, out: captured.out }).toEqual({
			code: 0,
			out: captured.out,
		});
		const free = Bun.listen({
			hostname: "127.0.0.1",
			port: 0,
			socket: { data() {} },
		});
		const { port } = free;
		free.stop(true);
		// spike B: langgraph dev takes the env file's NODE_OPTIONS only when its process has none
		const { NODE_OPTIONS: _shells, ...env } = Bun.env;
		server = spawn(
			"npx",
			[
				"-y",
				"@langchain/langgraph-cli",
				"dev",
				"--no-browser",
				"--no-reload",
				// bound to `localhost` it takes ::1 on some Linux hosts, where gbench reaches 127.0.0.1 (T77)
				"--host",
				"127.0.0.1",
				"--port",
				String(port),
			],
			{
				cwd: session.folder,
				env,
				stdio: "ignore",
				windowsHide: true,
				shell: process.platform === "win32",
				detached: process.platform !== "win32",
			},
		);
		const url = `http://127.0.0.1:${port}`;
		await until("the example served", 120_000, () =>
			fetch(`${url}/ok`).then(
				({ ok }) => ok,
				() => false,
			),
		);
		// its words beside the code, so a refusal says why in the run's log (T91)
		const attached = await session.gbench("attach", url);
		expect({ code: attached.code, out: attached.out }).toEqual({
			code: 0,
			out: attached.out,
		});
		const bare = await session.gbench();
		expect(bare.out.split("\n")[0]).toMatch(
			/^graph-bench \S+ · store capture: on$/,
		);
		expect(bare.out.split("\n")[1]).toStartWith("page http://");

		const input = await session.inputFile("intake.json", { userId: "u1" });
		expect(
			(await session.gbench("run", "intake_js", "--input-file", input)).code,
		).toBe(0);
		await until("the nested run kept", 10_000, async () =>
			(await session.gbench("record", "1")).out.includes("· 2 runs ·"),
		);
		const cost = await session.gbench("show", "intake_js/r1", "--cost");
		expect(cost.out).toContain("· 1 call ·");
		const nested = await session.gbench("show", "profile_reading_js/r1");
		expect(nested.out).toContain("calls: 1 model call");
		expect(nested.out).not.toContain("duration 0.0 s");
		// its root's origin, its root run named (T16)
		expect(nested.out).toMatch(
			/^started by graph-bench .*, nested in intake_js\/r1$/m,
		);
		// L-6, L-13: the two lead to each other: the parent's call it began in, the nested run named on that call's line
		expect(nested.out).toMatch(/^nested at the call intake_js\/r1\/\d{4}$/m);
		expect((await session.gbench("show", "intake_js/r1")).out).toContain(
			"in profile_reading_js/r1",
		);
		expect((await session.gbench("show", "profile_reading_js")).out).toMatch(
			/profile_reading_js\/r1 .* in intake_js\/r1 /,
		);

		// H-1: the runs change only profile_writes, which no run reads; the hook never reads a write's before, so the three
		// runs start on one seed: one case each graph, the others its duplicates
		await capSet(session, 1);
		for (const _ of [2, 3])
			expect(
				(await session.gbench("run", "intake_js", "--input-file", input)).code,
			).toBe(0);
		await until("the third run kept", 10_000, async () =>
			(await session.gbench("record", "1")).out.includes("· 6 runs ·"),
		);
		let pool = "";
		await until("the entries tagged", 15_000, async () => {
			pool = (await session.gbench("record")).out;
			return (
				/intake_js: .*tags user u1 1/.test(pool) &&
				/profile_reading_js: .*tags user u1 1/.test(pool)
			);
		});
		expect(pool).toContain("intake_js: 1 recorded (1 server)");
		expect(pool).toContain(
			"profile_reading_js: 1 recorded (1 server) · inside intake_js",
		);
		await Bun.sleep(3_000);
		// 6 entries, the program given the same input and seed for every intake and its nested profile read: run once
		expect(readFileSync(tagged, "utf8").length).toBe(1);
	},
	FLOW_TEST_LIMIT_MS,
);
