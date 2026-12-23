// T12: the judge files handed out outlive the bench: one started again (another process on the same records) knows
// each file is out, and hands none of them out again before its judge had its time.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Compare } from "../compare";
import { Records } from "../records";
import { Work } from "./line-queue";

test("a bench restarted after handing out a judge file hands it out to nobody else", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-handouts-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	expect(
		Compare.handOut(["judge-1.txt"], Work.handed(records), Date.now()),
	).toEqual(["judge-1.txt"]);
	Work.keepHanded(records);
	records.close();
	// the bench started again: a fresh process, nothing in its memory
	const script = `
		import { Compare } from ${JSON.stringify(join(import.meta.dir, "..", "compare", "index.ts"))};
		import { Records } from ${JSON.stringify(join(import.meta.dir, "..", "records", "index.ts"))};
		import { Work } from ${JSON.stringify(join(import.meta.dir, "line-queue.ts"))};
		const records = Records.open(${JSON.stringify(folder)}, { home: ${JSON.stringify(home)}, clock: () => new Date() });
		console.log(JSON.stringify(Compare.handOut(["judge-1.txt", "judge-2.txt"], Work.handed(records), Date.now())));
		records.close();`;
	const ran = Bun.spawn(["bun", "-e", script], {
		stdout: "pipe",
		windowsHide: true,
	});
	const said = await new Response(ran.stdout).text();
	expect(await ran.exited).toBe(0);
	expect(JSON.parse(said)).toEqual(["judge-2.txt"]);
});
