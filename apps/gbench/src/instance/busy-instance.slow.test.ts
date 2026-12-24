// A saturated instance under many commands at once (field, 2026-12-14): its process blocks, every command waits for it
// and is answered; none starts a second one, none trips on the start lock. The instance is a stand-in that answers what a
// command asks of one and blocks on demand; when it is of an older version, one command replaces it with a real one.
import { afterEach, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { processIsAlive } from "../lib/process-alive";
import { GBENCH_VERSION } from "../lib/version";
import { freePortFrom } from "./folder-port";
import {
	canonicalFolder,
	readInstanceRecord,
	writeInstanceRecord,
} from "./instance-record";

const COMMANDS = 12;
const entry = join(import.meta.dir, "..", "main.ts");
const savedHome = process.env.GBENCH_HOME;
const ends: (() => void)[] = [];
afterEach(() => {
	for (const end of ends.splice(0).reverse()) end();
	if (savedHome === undefined) delete process.env.GBENCH_HOME;
	else process.env.GBENCH_HOME = savedHome;
});

const STAND_IN = `
const [port, folder, version, stopBlocks] = process.argv.slice(2);
Bun.serve({ hostname: "127.0.0.1", port: Number(port), idleTimeout: 0, fetch(request) {
	const { pathname, searchParams } = new URL(request.url);
	if (pathname === "/block") { setTimeout(() => Bun.sleepSync(Number(searchParams.get("ms"))), 20); return new Response("blocks"); }
	if (pathname === "/_instance/stop") { setTimeout(() => { Bun.sleepSync(Number(stopBlocks)); Bun.write(folder + "/ended-itself", "yes").then(() => process.exit(0)); }, 20); return Response.json({ stopping: true }); }
	if (pathname === "/_instance/ping") return Response.json({ folder, pid: process.pid, version, authHeader: false });
	// a verb is answered as the instance does: its lines, the answer last (VERB_LINES)
	return new Response(JSON.stringify({ answer: { kind: "show", address: "gbench://", data: {}, truncated: false, next: [], text: "stand-in answered", exit: 0 } }) + "\\n");
} });`;

async function busyInstance(version: string, stopBlocksMs = 0) {
	const scratch = mkdtempSync(join(tmpdir(), "gbench-busy-"));
	process.env.GBENCH_HOME = join(scratch, "home");
	mkdirSync(join(scratch, "project"));
	const folder = canonicalFolder(join(scratch, "project"));
	const script = join(scratch, "stand-in.ts");
	writeFileSync(script, STAND_IN);
	const port = freePortFrom(47_500);
	const child = Bun.spawn(
		// its command line, as a bench's, runs the serve verb on the folder: what a forced end checks first (IS-1)
		[
			"bun",
			script,
			String(port),
			folder,
			version,
			String(stopBlocksMs),
			"__serve-instance",
		],
		{ windowsHide: true },
	);
	ends.push(() => child.kill());
	writeInstanceRecord({
		folder,
		port,
		secret: "s",
		pid: child.pid,
		startedAt: new Date().toISOString(),
	});
	for (let tries = 0; tries < 50; tries++) {
		if (await fetch(`http://127.0.0.1:${port}/`).catch(() => null)) break;
		await Bun.sleep(100);
	}
	return { folder, port, child };
}

const command = async (folder: string) => {
	const { GBENCH_BUILD: _build, ...environment } = process.env;
	const ran = Bun.spawn(["bun", entry, "show", "@interrupted"], {
		cwd: folder,
		env: { ...environment, GBENCH_NO_HUB: "1" },
		stdout: "pipe",
		stderr: "pipe",
		windowsHide: true,
	});
	const [out, err] = await Promise.all([
		new Response(ran.stdout).text(),
		new Response(ran.stderr).text(),
	]);
	return { code: await ran.exited, said: `${out}${err}` };
};

const locksLeft = () =>
	readdirSync(join(process.env.GBENCH_HOME ?? "", "instances")).filter((name) =>
		name.endsWith(".lock"),
	);

for (const seconds of [15, 30])
	test.skipIf(!process.env.GBENCH_SLOW)(
		`an instance that blocks ${seconds} s under ${COMMANDS} commands: all answered, still the one`,
		async () => {
			const { folder, port, child } = await busyInstance(GBENCH_VERSION);
			await fetch(`http://127.0.0.1:${port}/block?ms=${seconds * 1000}`);
			const answers = await Promise.all(
				Array.from({ length: COMMANDS }, () => command(folder)),
			);
			// what the instance answered, then the line every read ends on
			for (const { code, said } of answers)
				expect([code, said]).toEqual([
					0,
					expect.stringMatching(/^stand-in answered\nnext: gbench\n$/),
				]);
			expect(readInstanceRecord(folder)?.pid).toBe(child.pid);
			expect(locksLeft()).toEqual([]);
		},
		90_000,
	);

for (const [when, blocksMs, stopBlocksMs] of [
	["blocks 15 s", 15_000, 0],
	["answers, then blocks 15 s once asked to stop", 0, 15_000],
] as const)
	test.skipIf(!process.env.GBENCH_SLOW)(
		`an older instance that ${when}, under ${COMMANDS} commands: ends by itself, replaced once on its port, never joined`,
		async () => {
			const { folder, port, child } = await busyInstance("0.0.9", stopBlocksMs);
			if (blocksMs)
				await fetch(`http://127.0.0.1:${port}/block?ms=${blocksMs}`);
			const answers = await Promise.all(
				Array.from({ length: COMMANDS }, () => command(folder)),
			);
			ends.push(() => {
				Bun.spawnSync(["bun", entry, "--stop"], {
					cwd: folder,
					env: { ...process.env, GBENCH_NO_HUB: "1" },
					windowsHide: true,
				});
			});
			const said = answers.map((each) => each.said);
			expect(
				said.filter((each) => /bad address|gave up|busy/.test(each)),
			).toEqual([]);
			expect(answers.map((each) => each.code)).toEqual(
				Array.from({ length: COMMANDS }, () => 0),
			);
			expect(said.filter((each) => each.includes("stand-in"))).toEqual([]);
			const restarted = said.filter((each) =>
				each.includes("restarted this folder's instance"),
			);
			expect(restarted).toHaveLength(1);
			// the address of the page, as on a start
			expect(restarted[0]).toContain("; the page: http://");
			expect(processIsAlive(child.pid)).toBe(false);
			// asked, never killed
			expect(existsSync(join(folder, "ended-itself"))).toBe(true);
			const now = readInstanceRecord(folder);
			expect(now?.port).toBe(port);
			expect(now?.pid && processIsAlive(now.pid)).toBe(true);
			expect(locksLeft()).toEqual([]);
		},
		90_000,
	);

test.skipIf(!process.env.GBENCH_SLOW)(
	"IS-1: an older instance that never ends once asked to stop is ended by its tree at the limit, and replaced",
	async () => {
		const { folder, port, child } = await busyInstance("0.0.9", 600_000);
		const answer = await command(folder);
		ends.push(() => {
			Bun.spawnSync(["bun", entry, "--stop"], {
				cwd: folder,
				env: { ...process.env, GBENCH_NO_HUB: "1" },
				windowsHide: true,
			});
		});
		expect(answer.said).not.toContain("the bench is broken");
		expect(answer.said).toContain("restarted this folder's instance");
		expect(answer.code).toBe(0);
		expect(processIsAlive(child.pid)).toBe(false);
		// ended, never by itself
		expect(existsSync(join(folder, "ended-itself"))).toBe(false);
		const now = readInstanceRecord(folder);
		expect(now?.port).toBe(port);
		expect(now?.pid && processIsAlive(now.pid)).toBe(true);
		expect(locksLeft()).toEqual([]);
	},
	150_000,
);
