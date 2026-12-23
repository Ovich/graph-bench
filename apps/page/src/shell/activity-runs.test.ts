// G-7: the app's own runs write no Activity; the foot says them among the agent's acts, by time, so its newest line is
// the turn's newest run, never an old event.
import { expect, test } from "bun:test";
import type { ActivityRow, RunListing } from "@graph-bench/contracts";
import { withAppRunRows } from "./activity-runs";

const run = (
	graphId: string,
	name: string,
	startedAt: string,
	startedBy = "app",
) => ({ graphId, name, startedAt, startedBy, status: "success" }) as RunListing;
const verb: ActivityRow = {
	seq: 7,
	at: "2026-12-23T11:20:00.000Z",
	kind: "verb",
	act: true,
	graphId: "profile_reading",
	run: "r156",
	command: "gbench show profile_reading/r156",
	text: "shown",
};

test("G-7: app runs newer than the last act come after it, oldest first as the rows go: the foot's last line is the newest run", () => {
	const rows = withAppRunRows(
		[verb],
		[
			run("intake", "r30", "2026-12-23T12:56:00.000Z"),
			run("application", "r390", "2026-12-23T12:45:00.000Z"),
			run("agent_js", "r3", "2026-12-23T12:50:00.000Z", "graph-bench"),
		],
	);
	expect(rows.map((row) => row.run)).toEqual(["r156", "r390", "r30"]);
	expect(rows.at(-1)).toMatchObject({
		graphId: "intake",
		run: "r30",
		kind: "event",
		act: false,
		text: "intake/r30 ran in the app",
	});
});

test("an app run Activity already holds a row of is not said twice; seeded runs are said as seeded", () => {
	const rows = withAppRunRows(
		[verb],
		[
			run("profile_reading", "r156", "2026-12-23T11:19:00.000Z"),
			run("intake", "seeded-1", "2026-12-23T03:14:00.000Z", "seeded"),
		],
	);
	expect(rows.map((row) => row.text)).toEqual([
		"intake/seeded-1 ran, seeded",
		"shown",
	]);
	// each synthetic row keeps a key of its own, below every real seq
	expect(rows[0]?.seq).toBeLessThan(0);
});
