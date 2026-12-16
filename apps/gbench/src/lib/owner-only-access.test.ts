import { expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir, userInfo } from "node:os";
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

test.skipIf(!windows)(
	"Windows: a folder already its owner's is left as it is, what is written in it later is the owner's alone, and one open to others is cut again",
	() => {
		const root = scratch();
		const icacls = (...args: string[]) =>
			Bun.spawnSync(["icacls", ...args], { windowsHide: true })
				.stdout.toString()
				.split(/\r?\n/)
				.filter((line) => line.includes(":("))
				.map((line) => line.slice(line.lastIndexOf("\\") + 1).trim());
		try {
			const project = join(root, "projects", "abc");
			mkdirSync(project, { recursive: true });
			const early = join(project, "early.txt");
			writeFileSync(early, "before");
			const user = userInfo().username;
			expect(restrictToOwner(project, 0o700)).toBe(true);
			const cut = icacls(project);
			expect(cut).toEqual([`${user}:(OI)(CI)(F)`]);
			// the next start: nothing to do, whatever the folder holds
			expect(restrictToOwner(project, 0o700)).toBe(false);
			expect(icacls(project)).toEqual(cut);
			const lab = join(project, "labs", "l1");
			mkdirSync(lab, { recursive: true });
			writeFileSync(join(lab, "late.txt"), "after");
			for (const file of [early, join(lab, "late.txt")])
				expect(icacls(file)).toEqual([`${user}:(I)(F)`]);
			// opened to everyone (S-1-1-0) by hand: cut again
			icacls(project, "/grant", "*S-1-1-0:(OI)(CI)R");
			expect(icacls(project)).toHaveLength(2);
			expect(restrictToOwner(project, 0o700)).toBe(true);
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
