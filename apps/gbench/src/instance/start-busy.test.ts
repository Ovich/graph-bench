// T102: a busy instance is not a broken bench. A command that waits on an instance another command is starting waits
// T38's one bound (30 s), not 10 s: one that answers in 12 s is joined; one alive past the bound is busy (exit 3, the same
// line again), never `--stop`, which would end the person's running capture.
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GBENCH_VERSION } from "../lib/version";
import { INSTANCE_BUSY_WAIT_MS, START_LOCK_STALE_MS } from "./consts";
import { portIsFree } from "./folder-port";
import {
	canonicalFolder,
	releaseStartLock,
	takeStartLock,
	writeInstanceRecord,
} from "./instance-record";

const entry = join(import.meta.dir, "..", "main.ts");
const PORTS = Array.from({ length: 20 }, (_, index) => 47_840 + index);
const savedHome = process.env.GBENCH_HOME;
const ends: (() => void)[] = [];
afterEach(() => {
	for (const end of ends.splice(0).reverse()) end();
	if (savedHome === undefined) delete process.env.GBENCH_HOME;
	else process.env.GBENCH_HOME = savedHome;
});

/** An instance being started that answers only after `answersAfterMs` (never, when null): its process lives meanwhile. */
const STAND_IN = `
const [port, folder, version, after] = process.argv.slice(2);
await Bun.sleep(after === "never" ? 600_000 : Number(after));
Bun.serve({ hostname: "127.0.0.1", port: Number(port), fetch(request) {
	if (new URL(request.url).pathname === "/_instance/ping") return Response.json({ folder, pid: process.pid, version, authHeader: false });
	return new Response(JSON.stringify({ answer: { kind: "show", address: "gbench://", data: {}, truncated: false, next: [], text: "stand-in answered", exit: 0 } }) + "\\n");
} });`;

/** Another command is starting this folder's instance (its start lock taken), which answers late or never. */
function startingInstance(answersAfterMs: number | null) {
	const scratch = mkdtempSync(join(tmpdir(), "gbench-start-busy-"));
	process.env.GBENCH_HOME = join(scratch, "home");
	mkdirSync(join(scratch, "project"));
	const folder = canonicalFolder(join(scratch, "project"));
	const script = join(scratch, "stand-in.ts");
	writeFileSync(script, STAND_IN);
	// within the ports this run may use (47840–47859)
	const port = PORTS.find(portIsFree) as number;
	PORTS.splice(PORTS.indexOf(port), 1);
	const child = Bun.spawn(
		[
			"bun",
			script,
			String(port),
			folder,
			GBENCH_VERSION,
			answersAfterMs === null ? "never" : String(answersAfterMs),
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
	expect(takeStartLock(folder, START_LOCK_STALE_MS)).toBe(true);
	ends.push(() => releaseStartLock(folder));
	return folder;
}

async function command(folder: string) {
	const { GBENCH_BUILD: _build, ...environment } = process.env;
	const ran = Bun.spawn(["bun", entry, "show", "@interrupted"], {
		cwd: folder,
		env: { ...environment, GBENCH_NO_HUB: "1", GBENCH_NO_DISCOVER: "1" },
		stdout: "pipe",
		stderr: "pipe",
		windowsHide: true,
	});
	const [out, err] = await Promise.all([
		new Response(ran.stdout).text(),
		new Response(ran.stderr).text(),
	]);
	return { code: await ran.exited, said: `${out}${err}` };
}

test("T102: an instance another command starts that answers in 12 s is joined, not called broken", async () => {
	const folder = startingInstance(12_000);
	const { code, said } = await command(folder);
	expect(said).toContain("stand-in answered");
	expect(said).not.toContain("broken");
	expect(code).toBe(0);
}, 40_000);

test("T102: one alive past the bound is busy: exit 3, the same line again, never --stop", async () => {
	const folder = startingInstance(null);
	const at = performance.now();
	const { code, said } = await command(folder);
	expect(performance.now() - at).toBeGreaterThanOrEqual(INSTANCE_BUSY_WAIT_MS);
	expect(code).toBe(3);
	expect(said).toContain("instance busy");
	expect(said).toContain("gbench show '@interrupted'");
	expect(said).not.toContain("--stop");
	expect(said).not.toContain("broken");
}, 60_000);
