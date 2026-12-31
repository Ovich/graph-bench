// The judge watch reads only while judging can be under way: an idle bench reads nothing every 5 s.
import { afterAll, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Compare } from "../compare";
import { Work } from "../experiment/work";
import { Records } from "../records";
import { JUDGE_WATCH_AFTER_MS, startJudgeWatch } from "./judge-watch";
import type { InstanceContext } from "./verb-routes";

const home = mkdtempSync(join(tmpdir(), "gbench-judge-watch-"));
const folder = join(home, "project");
mkdirSync(folder);
const records = Records.open(folder, { home, clock: () => new Date() });
afterAll(() => records.close());

test("idle, the watch reads nothing; a file handed out lately, it reads the judges' answers", () => {
	const read = spyOn(Compare, "readJudgesNow").mockReturnValue([]);
	const watch = startJudgeWatch(
		{ records } as unknown as InstanceContext,
		() => 0,
	);
	try {
		watch.tick();
		expect(read).not.toHaveBeenCalled();
		Work.handed(records).set("old.txt", {
			at: Date.now() - JUDGE_WATCH_AFTER_MS - 1,
			times: 1,
		});
		watch.tick();
		expect(read).not.toHaveBeenCalled();
		Work.handed(records).set("new.txt", { at: Date.now(), times: 1 });
		watch.tick();
		expect(read).toHaveBeenCalledTimes(1);
	} finally {
		watch.stop();
		read.mockRestore();
	}
});
