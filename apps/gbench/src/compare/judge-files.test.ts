// T96 #11: judges' hand-outs stand under the project's own folder, like all its other data; a comparison begun in the
// home's former `judges/<project>/` is found where it is.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	formerJudgesHomeOf,
	judgesFolderOf,
	judgesHomeOf,
} from "./judge-files";

test("a comparison's files under the project's folder; one begun in the former place found there", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-judges-"));
	const project = {
		id: "abc123",
		recordsFolder: join(home, "projects", "abc123"),
	};
	expect(judgesHomeOf(project)).toBe(join(project.recordsFolder, "judges"));
	expect(judgesFolderOf(project, 2)).toBe(
		join(project.recordsFolder, "judges", "compare-2"),
	);
	const former = join(home, "judges", "abc123", "compare-1");
	expect(formerJudgesHomeOf(project)).toBe(join(home, "judges", "abc123"));
	mkdirSync(former, { recursive: true });
	expect(judgesFolderOf(project, 1)).toBe(former);
	expect(judgesFolderOf(project, 2)).toBe(
		join(project.recordsFolder, "judges", "compare-2"),
	);
});
