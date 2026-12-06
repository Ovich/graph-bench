import { expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repairUnreadableFolder, restrictToOwner } from "./owner-only-access";

const windows = process.platform === "win32";
const scratch = () => mkdtempSync(join(tmpdir(), "owner-only-"));

test.skipIf(!windows)(
	"Windows: `capture on` before the first instance start leaves the capture folder usable once the project folder is cut to its owner",
	() => {
		const root = scratch();
		try {
			// `gbench capture on` makes the folder first, with the inherited ACL...
			const project = join(root, "projects", "abc");
			const capture = join(project, "capture");
			mkdirSync(capture, { recursive: true });
			writeFileSync(join(capture, "1.jsonl"), "{}\n");
			// ...then the instance's first start cuts the project folder to its owner.
			restrictToOwner(project, 0o700);
			expect(readdirSync(capture)).toEqual(["1.jsonl"]);
			writeFileSync(join(capture, "2.jsonl"), "{}\n");
			expect(repairUnreadableFolder(capture)).toBe(false);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	},
);

test.skipIf(!windows)(
	"Windows: a folder an earlier cut left unreadable is repaired once",
	() => {
		const root = scratch();
		try {
			const locked = join(root, "locked");
			mkdirSync(locked);
			Bun.spawnSync(["icacls", locked, "/inheritance:r"], {
				stdout: "ignore",
				stderr: "ignore",
				windowsHide: true,
			});
			expect(() => readdirSync(locked)).toThrow();
			expect(repairUnreadableFolder(locked)).toBe(true);
			expect(readdirSync(locked)).toEqual([]);
			expect(repairUnreadableFolder(locked)).toBe(false);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	},
);

test.skipIf(windows)(
	"POSIX: both the project folder and the capture folder stay 0700, and nothing is repaired",
	() => {
		const root = scratch();
		try {
			const project = join(root, "abc");
			const capture = join(project, "capture");
			mkdirSync(capture, { recursive: true, mode: 0o700 });
			restrictToOwner(project, 0o700);
			expect(statSync(project).mode & 0o777).toBe(0o700);
			expect(statSync(capture).mode & 0o777).toBe(0o700);
			expect(repairUnreadableFolder(capture)).toBe(false);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	},
);
