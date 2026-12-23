// The page's reads of a run on their own thread answer what the instance's thread answers, before the reader is up,
// while it is, and after it failed; a run written since is read by the next one.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { type PageReader, startPageReader } from "./page-reader";
import { RUN_READS, type RunReadPath, runReadOf } from "./run-reads";

const homeBefore = process.env.GBENCH_HOME;
let reader: PageReader | undefined;
afterEach(() => {
	reader?.stop();
	if (homeBefore === undefined) delete process.env.GBENCH_HOME;
	else process.env.GBENCH_HOME = homeBefore;
});

const runCreated = (records: Records, name: string) =>
	records.runs.create({
		runId: `id-${name}`,
		graphId: "g",
		name,
		threadId: "t1",
		worktree: "",
		commit: "",
		startedBy: "human",
		input: { question: "why?" },
		startedAt: "2026-12-23T10:00:00.000Z",
	} as Parameters<Records["runs"]["create"]>[0]);

const params = { graphId: "g", run: "r1", call: "1", channel: "question" };
const requestOf = (path: string, search = "") =>
	Object.assign(new Request(`http://localhost${path}${search}`), {
		params,
	}) as unknown as Bun.BunRequest<string>;

test("every read of a run is the same from the reader's thread, and once it stopped", async () => {
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-reader-home-"));
	const folder = mkdtempSync(join(tmpdir(), "gbench-reader-"));
	const records = Records.open(folder, { clock: () => new Date() });
	runCreated(records, "r1");
	const started = startPageReader(records, folder);
	reader = started;
	const allSame = async () => {
		for (const path of Object.keys(RUN_READS) as RunReadPath[]) {
			const request = requestOf(path, "?graph=g&block=1");
			const own = runReadOf(records, { path, params, url: request.url });
			const answered = await started.answer(path, request);
			expect([path, answered.status, await answered.text()]).toEqual([
				path,
				own.status,
				await own.text(),
			]);
		}
	};
	expect(started.isUp()).toBe(false);
	await allSame();
	while (!started.isUp()) await Bun.sleep(5);
	await allSame();
	runCreated(records, "r2");
	const runs = await started.answer("/api/runs", requestOf("/api/runs"));
	expect(await runs.text()).toContain('"r2"');
	started.stop();
	expect(started.isUp()).toBe(false);
	await allSame();
	records.close();
});
