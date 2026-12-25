// A test's own bench home: `GBENCH_HOME` a scratch folder for the file's tests, the one before put back and the folder
// removed after, so no test writes into the person's ~/.graph-bench (tests/conventions/scratch-home.test.ts).
import { afterAll, beforeAll } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Call at the top of a test file; the scratch home, `GBENCH_HOME` while the file's tests run. */
export function useScratchBenchHome(): string {
	const scratch = mkdtempSync(join(tmpdir(), "gbench-home-"));
	const home = join(scratch, ".graph-bench");
	const before = process.env.GBENCH_HOME;
	beforeAll(() => {
		process.env.GBENCH_HOME = home;
	});
	afterAll(() => {
		if (before === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = before;
		rmSync(scratch, { recursive: true, force: true });
	});
	return home;
}
