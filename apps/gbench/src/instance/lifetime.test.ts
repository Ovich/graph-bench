// The instance's idle rule (graph-bench-connect#D3, #D20) on a fake clock, and the version compare (#D21).
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { compareVersions } from "./instance-version";
import {
	areServersUnused,
	type InstanceUse,
	isIdle,
	Lifetime,
} from "./lifetime";

const durations = { serversSilentMs: 120_000, nothingAttachedMs: 600_000 };
const unused: InstanceUse = {
	openPages: 0,
	verbsInProgress: 0,
	serversAttached: true,
	serversKept: false,
	lastKeptUseMs: 0,
	lastServerAnswerMs: 0,
	lastUseMs: 0,
};

test("servers silent 2 min, no page, no verb: idle", () => {
	expect(isIdle(unused, 119_999, durations)).toBe(false);
	expect(isIdle(unused, 120_000, durations)).toBe(true);
});

test("S20.2: a version's server kept for the next line, it ends 10 min after the last use, not 2", () => {
	const keeping = { ...unused, serversKept: true };
	expect(isIdle(keeping, 599_999, durations)).toBe(false);
	expect(isIdle(keeping, 600_000, durations)).toBe(true);
});

test("S20.2: kept servers are stopped 10 min after the last line at work ended, a page open, never while one works", async () => {
	const kept = { ...unused, serversKept: true, openPages: 1 };
	expect(areServersUnused(kept, 540_000, durations)).toBe(false);
	expect(areServersUnused(kept, 600_000, durations)).toBe(true);

	const home = mkdtempSync(join(tmpdir(), "gbench-kept-servers-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	let nowMs = Date.parse("2026-12-24T08:00:00Z");
	const clock = () => new Date(nowMs);
	const records = Records.open(folder, { home, clock });
	let [isAtWork, areUp, stops, idles] = [true, true, 0, 0];
	const lifetime = Lifetime.start(
		{ folder, clock, authHeader: undefined, records },
		{
			onIdle: () => idles++,
			keptServers: {
				areUp: () => areUp,
				areInUse: () => isAtWork,
				stop: () => {
					areUp = false;
					stops++;
				},
			},
		},
		durations,
	);
	lifetime.pageOpened();
	const later = async (minutes: number) => {
		nowMs += minutes * 60_000;
		await Bun.sleep(1_100);
	};
	await later(30);
	expect(stops).toBe(0);
	isAtWork = false;
	await later(9);
	expect(stops).toBe(0);
	await later(1);
	expect(stops).toBe(1);
	await later(20);
	expect([stops, idles]).toEqual([1, 0]);
	lifetime.stop();
	records.close();
}, 20_000);

test("servers silent, but used since: idle 2 min after the last use", () => {
	const used = { ...unused, lastUseMs: 115_000 };
	expect(isIdle(used, 234_999, durations)).toBe(false);
	expect(isIdle(used, 235_000, durations)).toBe(true);
});

test("an open page or a verb in progress keeps it alive", () => {
	expect(isIdle({ ...unused, openPages: 1 }, 1e9, durations)).toBe(false);
	expect(isIdle({ ...unused, verbsInProgress: 1 }, 1e9, durations)).toBe(false);
});

test("nothing attached: idle 10 min after the last use", () => {
	const none = {
		...unused,
		serversAttached: false,
		lastServerAnswerMs: undefined,
	};
	expect(isIdle({ ...none, lastUseMs: 100 }, 600_099, durations)).toBe(false);
	expect(isIdle({ ...none, lastUseMs: 100 }, 600_100, durations)).toBe(true);
});

test("versions compare by three numeric parts, pre-release ignored", () => {
	expect(compareVersions("0.1.1", "0.1.0")).toBeGreaterThan(0);
	expect(compareVersions("0.1.0", "0.10.0")).toBeLessThan(0);
	expect(compareVersions("1.0.0-beta.1", "1.0.0")).toBe(0);
});

test("an attached server that never answers ends the instance once, after the silent span", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-lifetime-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date();
	const records = Records.open(folder, { home, clock });
	records.servers.upsert({
		url: "http://127.0.0.1:1",
		language: "js",
		state: "up",
	});
	let idleCalls = 0;
	const lifetime = Lifetime.start(
		{ folder, clock, authHeader: undefined, records },
		{ onIdle: () => idleCalls++ },
		{ serversSilentMs: 10, nothingAttachedMs: 10 },
	);
	lifetime.pageOpened();
	await Bun.sleep(1_200);
	expect(idleCalls).toBe(0);
	lifetime.pageClosed();
	await Bun.sleep(2_200);
	lifetime.stop();
	records.close();
	expect(idleCalls).toBe(1);
});

test("T73: an instance that only refused a verb, no page, nothing attached, ends once the nothing-attached span passes", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-lifetime-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date();
	const records = Records.open(folder, { home, clock });
	let idleCalls = 0;
	const lifetime = Lifetime.start(
		{ folder, clock, authHeader: undefined, records },
		{ onIdle: () => idleCalls++ },
		{ serversSilentMs: 60_000, nothingAttachedMs: 1_500 },
	);
	// the refused `purge --all`: one verb in and out
	lifetime.verbStarted();
	lifetime.verbEnded();
	await Bun.sleep(1_100);
	expect(idleCalls).toBe(0);
	await Bun.sleep(1_600);
	lifetime.stop();
	records.close();
	expect(idleCalls).toBe(1);
});
