// The newest mark per grader, target and check (grades#1252): the answers are known by hand, the window included.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";

/** Records whose grades are filed at the time each call names, so a window is the one a test says. */
function recordsFiling() {
	const home = mkdtempSync(join(tmpdir(), "gbench-grades-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	let now = "2026-12-01T00:00:00.000Z";
	const records = Records.open(folder, { home, clock: () => new Date(now) });
	return {
		records,
		filed: (at: string, n: number, ok: boolean, by: string, check?: string) => {
			now = at;
			records.grades.add({
				target: { kind: "try", variant: "v", n },
				ok,
				why: "w",
				by,
				...(check ? { check } : {}),
			});
		},
	};
}
const T = (hour: number) =>
	`2026-12-01T${String(hour).padStart(2, "0")}:00:00.000Z`;

test("the newest mark per grader, target and check is kept, in order of id", () => {
	const { records, filed } = recordsFiling();
	filed(T(1), 1, false, "ids"); // 1, replaced by 3
	filed(T(2), 1, true, "scope"); // 2, another grader
	filed(T(3), 1, true, "ids"); // 3
	filed(T(4), 1, false, "ids", "short"); // 4, another check
	filed(T(5), 2, false, "ids"); // 5, another target
	expect(
		records.grades
			.list({ variant: "v" })
			.map((each) => [each.id, each.by, each.check, each.ok]),
	).toEqual([
		[2, "scope", undefined, true],
		[3, "ids", undefined, true],
		[4, "ids", "short", false],
		[5, "ids", undefined, false],
	]);
});

test("regraded marks the mark that replaced an earlier one, and only it", () => {
	const { records, filed } = recordsFiling();
	filed(T(1), 1, false, "ids");
	filed(T(2), 1, true, "ids");
	filed(T(3), 2, true, "ids");
	expect(
		records.grades
			.list({ variant: "v" })
			.map((each) => [each.id, each.regraded]),
	).toEqual([
		[2, true],
		[3, undefined],
	]);
});

test("since and until pick the window; the newest and regraded are those within it", () => {
	const { records, filed } = recordsFiling();
	filed(T(10), 1, false, "ids"); // 1
	filed(T(11), 1, true, "ids"); // 2
	filed(T(12), 1, false, "ids"); // 3
	filed(T(13), 1, true, "ids"); // 4
	const within = (since?: string, until?: string) =>
		records.grades
			.list({
				variant: "v",
				...(since ? { since } : {}),
				...(until ? { until } : {}),
			})
			.map((each) => [each.id, each.regraded]);
	expect(within()).toEqual([[4, true]]);
	expect(within(T(11), T(12))).toEqual([[3, true]]);
	expect(within(T(12))).toEqual([[4, true]]);
	expect(within(undefined, "2026-12-01T10:30:00.000Z")).toEqual([
		[1, undefined],
	]);
	expect(within("2026-12-01T13:00:01.000Z")).toEqual([]);
});
