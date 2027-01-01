// T151b: a line said once is the first CLI read's (a bare `gbench`, `doctor`), never the page's: its polls take nothing.
// Each such line is also an Activity row, so the page shows it for good, and the page's banner's for a day.
import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { folderWith } from "../calls/capture-fixture-files";
import { Records } from "../records";
import { answerVerb } from "./control-api";
import { stateOf } from "./polled-state.fixture";
import type { InstanceContext } from "./verb-routes";

const noDiscovery = process.env.GBENCH_NO_DISCOVER;
beforeEach(() => {
	process.env.GBENCH_NO_DISCOVER = "1";
});
afterEach(() => {
	if (noDiscovery === undefined) delete process.env.GBENCH_NO_DISCOVER;
	else process.env.GBENCH_NO_DISCOVER = noDiscovery;
});

function instanceOver() {
	const { records, folder } = folderWith();
	const context: InstanceContext = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
		defaultServers: [],
		runningServers: () => Promise.resolve([]),
	};
	const poll = () => {
		// the instance's watch, each second (`now-watch.ts`)
		records.activity.addSaidOnce();
		return stateOf({
			records,
			discovery: { assistantOf: () => undefined },
			instance: { port: 0, startedAt: "", version: "" },
		});
	};
	const bareGbench = async () =>
		(
			await answerVerb(context, "brief", {
				verb: "brief",
				args: [],
				flags: {},
				folder,
			})
		).text;
	const rowsSaying = (line: string) =>
		records.activity.tail(100).filter((row) => row.text === line);
	return { records, poll, bareGbench, rowsSaying };
}

const NOTICES = [
	"completed 2 calls an earlier intake had cut (V3-17)",
	"records of 2 checkouts gathered into this project on 2026-12-22 10:00: one kept, two dropped; copies in /x",
	"3 app cases seeded from their recorded reads",
];

for (const line of NOTICES)
	test(`T151b: polled 3 times, then a bare gbench: "${line.slice(0, 30)}…" said once by the CLI, an Activity row for good`, async () => {
		const { records, poll, bareGbench, rowsSaying } = instanceOver();
		Records.sayOnce(records.project.recordsFolder, line);
		for (let polls = 0; polls < 3; polls++) {
			const state = poll();
			// the banner's, each poll, independently of the CLI's line and the Activity row
			expect(state.gathered?.map((notice) => notice.text)).toEqual([line]);
			expect(state.activity.map((row) => row.text)).toContain(line);
		}
		expect(await bareGbench()).toContain(line);
		expect(await bareGbench()).not.toContain(line);
		// the CLI's line taken, the banner's still there
		expect(poll().gathered?.map((notice) => notice.text)).toEqual([line]);
		expect(rowsSaying(line)).toHaveLength(1);
		expect(rowsSaying(line)[0]?.kind).toBe("event");
	});

test("T151b: the banner's notices are the last day's: an older one is no poll's", () => {
	const { records, poll } = instanceOver();
	const now = Date.now();
	setSystemTime(new Date(now - 25 * 60 * 60 * 1000));
	Records.sayOnce(
		records.project.recordsFolder,
		"freed 1 KB at the bench's start",
	);
	setSystemTime(new Date(now - 60 * 60 * 1000));
	Records.sayOnce(
		records.project.recordsFolder,
		"freed 2 KB at the bench's start",
	);
	setSystemTime();
	expect(poll().gathered?.map((notice) => notice.text)).toEqual([
		"freed 2 KB at the bench's start",
	]);
});

test("T151b: a line its command already said (a restart, an upgrade's copy) is an Activity row only, never said again", async () => {
	const { records, poll, bareGbench, rowsSaying } = instanceOver();
	const line = "restarted this folder's instance (was 0.2.2)";
	Records.sayInActivity(records.project.recordsFolder, line);
	expect(await bareGbench()).not.toContain(line);
	// said by its command, never a banner's
	expect(poll().gathered).toBeUndefined();
	expect(rowsSaying(line)).toHaveLength(1);
});
