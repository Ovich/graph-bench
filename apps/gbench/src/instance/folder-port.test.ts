// The folder's port is the same across a restart (grounding#D19): a real detached instance, in a scratch home.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const scratch = mkdtempSync(join(tmpdir(), "gbench-port-"));
const folder = join(scratch, "project");
const entry = join(import.meta.dir, "..", "main.ts");
mkdirSync(folder);
const environment = {
	...process.env,
	HOME: scratch,
	USERPROFILE: scratch,
	GBENCH_HOME: join(scratch, ".graph-bench"),
	GBENCH_NO_HUB: "1",
};

function gbench(...args: string[]) {
	const run = Bun.spawnSync(["bun", entry, ...args, "--json"], {
		cwd: folder,
		windowsHide: true,
		env: environment,
	});
	return JSON.parse(run.stdout.toString()) as {
		data: { port: number; stopped?: boolean };
	};
}

afterAll(() => {
	gbench("--stop");
});

test("the folder's port is the same after --stop and a new start", () => {
	const first = gbench().data.port;
	expect(gbench("--stop").data.stopped).toBe(true);
	expect(gbench().data.port).toBe(first);
}, 30_000);
