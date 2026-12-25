// T96 #11: judges' hand-outs stand under the project's own folder, like all its other data; a comparison begun in the
// home's former `judges/<project>/` is found where it is.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { restrictToOwner } from "../lib/owner-only-access";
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

test("T114 #11: a comparison begun in the former place, once used, has that folder cut to its owner alone", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-judges-"));
	const project = {
		id: "def456",
		recordsFolder: join(home, "projects", "def456"),
	};
	const formerHome = formerJudgesHomeOf(project);
	mkdirSync(join(formerHome, "compare-1"), { recursive: true, mode: 0o755 });
	expect(judgesFolderOf(project, 1)).toBe(join(formerHome, "compare-1"));
	// already its owner's alone: a second cut has nothing to do (Windows: its ACL; POSIX: its mode)
	if (process.platform === "win32")
		expect(restrictToOwner(formerHome, 0o700)).toBe(false);
	else expect(statSync(formerHome).mode & 0o777).toBe(0o700);
});
