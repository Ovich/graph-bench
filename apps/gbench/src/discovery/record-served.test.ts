// A server that a `gbench record` of the project runs is found by its hook's load mark and its port: the machine's process
// list, late on a busy machine, is not needed for it.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { captureHookPaths } from "../capture";
import { Records } from "../records";
import { withRecordServed } from "./attached-servers";

const saved = process.env.GBENCH_HOME;
const home = mkdtempSync(join(tmpdir(), "gbench-recorded-"));
const stub = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch: () => new Response(),
});
beforeAll(() => {
	process.env.GBENCH_HOME = home;
});
afterAll(() => {
	stub.stop(true);
	if (saved === undefined) delete process.env.GBENCH_HOME;
	else process.env.GBENCH_HOME = saved;
});

test("a process list that fails leaves the record's own server known; with none of a record, whether one runs is not known", async () => {
	const [recorded, other] = ["recorded", "other"].map((name) => {
		const folder = join(home, name);
		mkdirSync(folder);
		return folder;
	}) as [string, string];
	// this process as the app a record (here, pid 1) runs: the mark its hook leaves
	const loaded = join(dirname(dirname(captureHookPaths().nodeHook)), "loaded");
	mkdirSync(loaded, { recursive: true });
	writeFileSync(
		join(loaded, String(process.pid)),
		`1 ${Date.now()} ${Records.captureFolder(recorded)}`,
	);
	const late = () => Promise.reject(new Error("no answer in time"));
	// its own server among them: other test files' servers may still listen in this process, and carry the mark too
	expect(await withRecordServed(late, recorded)).toContainEqual(
		expect.objectContaining({
			urls: [`http://localhost:${stub.port}`, stub.url.origin],
			folder: recorded,
		}),
	);
	await expect(withRecordServed(late, other)).rejects.toThrow("in time");
}, 30_000);
