// T151b: the said-once files are appended by any process at any time; reading and taking them never loses a line.
import { expect, test } from "bun:test";
import {
	appendFileSync,
	mkdtempSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	dropPastFromBanner,
	sayInActivity,
	sayOnce,
	takeSaidForActivity,
} from "./said-once";
import { recentSaidOnce } from "./said-once-banner";

const DAY_MS = 24 * 60 * 60 * 1000;
const noticeLine = (at: number, text: string) =>
	`${JSON.stringify({ at: new Date(at).toISOString(), text })}\n`;

test("a line appended to the banner while another drops the older ones survives it", () => {
	const folder = mkdtempSync(join(tmpdir(), "said-once-"));
	const banner = join(folder, "said-once-banner.txt");
	writeFileSync(
		banner,
		noticeLine(Date.now() - 2 * DAY_MS, "old") +
			noticeLine(Date.now(), "fresh"),
	);
	dropPastFromBanner(folder, () =>
		appendFileSync(banner, noticeLine(Date.now(), "appended meanwhile")),
	);
	expect(recentSaidOnce(folder).map((notice) => notice.text)).toContain(
		"fresh",
	);
	const kept = readFileSync(banner, "utf8");
	expect(kept).toContain("appended meanwhile");
	expect(kept).toContain("fresh");
	expect(kept).not.toContain('"old"');
});

test("notices whose Activity rows fail to be written are left for the next take", () => {
	const folder = mkdtempSync(join(tmpdir(), "said-once-"));
	sayInActivity(folder, "freed 1 KB");
	expect(() =>
		takeSaidForActivity(folder, () => {
			throw new Error("SQLITE_BUSY");
		}),
	).toThrow("SQLITE_BUSY");
	const written: string[] = [];
	takeSaidForActivity(folder, (notices) =>
		written.push(...notices.map((notice) => notice.text)),
	);
	expect(written).toEqual(["freed 1 KB"]);
	takeSaidForActivity(folder, (notices) =>
		written.push(...notices.map((notice) => notice.text)),
	);
	expect(written).toEqual(["freed 1 KB"]);
});

test("a poll drops nothing of the banner; the next line said drops what is past its day", () => {
	const folder = mkdtempSync(join(tmpdir(), "said-once-"));
	const banner = join(folder, "said-once-banner.txt");
	writeFileSync(banner, noticeLine(Date.now() - 2 * DAY_MS, "old"));
	expect(recentSaidOnce(folder)).toEqual([]);
	expect(readFileSync(banner, "utf8")).toContain('"old"');
	sayOnce(folder, "freed 1 KB");
	expect(recentSaidOnce(folder).map(({ text }) => text)).toEqual([
		"freed 1 KB",
	]);
	expect(readFileSync(banner, "utf8")).not.toContain('"old"');
});
