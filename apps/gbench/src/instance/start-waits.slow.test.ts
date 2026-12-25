// T117c: the instance's own start is waited on for its whole bound, whatever the command's waits used before it: a
// replacement after a long busy wait and a stop is joined, never said busy though it started.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Instance } from ".";
import { canonicalFolder } from "./instance-record";

const scratch = mkdtempSync(join(tmpdir(), "gbench-start-waits-"));
const saved = {
	GBENCH_HOME: process.env.GBENCH_HOME,
	GBENCH_NO_HUB: process.env.GBENCH_NO_HUB,
	GBENCH_NO_DISCOVER: process.env.GBENCH_NO_DISCOVER,
};
process.env.GBENCH_HOME = join(scratch, "home");
process.env.GBENCH_NO_HUB = "1";
process.env.GBENCH_NO_DISCOVER = "1";
mkdirSync(join(scratch, "project"));
const folder = canonicalFolder(join(scratch, "project"));
afterAll(async () => {
	await Instance.stop(folder).catch(() => {});
	for (const [name, value] of Object.entries(saved))
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
});

test("T117c: a start with the command's waits all used gets its whole start bound, and is joined", async () => {
	const started = await Instance.startOrJoin(folder, performance.now() - 1);
	expect(started.started).toBe(true);
	expect(started.port).toBeGreaterThan(0);
}, 60_000);
