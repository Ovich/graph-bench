// T121: a page links to its own home's index alone, from that home's hub record, its process alive; none otherwise.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { homeHubUrlOf, hubSkipped, writeHubRecord } from "./home-hub";

const homeWithHub = (pid: number) => {
	const home = mkdtempSync(join(tmpdir(), "gbench-home-hub-"));
	writeHubRecord(home, {
		port: 47_861,
		pid,
		version: "0.0.0",
		startedAt: "2026-12-22T00:00:00.000Z",
	});
	return home;
};

test("a home whose hub runs links to that hub's port; GBENCH_NO_HUB or CI, none", () => {
	const home = homeWithHub(process.pid);
	try {
		expect(homeHubUrlOf(home, {})).toBe("http://localhost:47861/");
		expect(homeHubUrlOf(home, { GBENCH_NO_HUB: "1" })).toBeUndefined();
		expect(homeHubUrlOf(home, { CI: "true" })).toBeUndefined();
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("a home with no hub record, or one whose process is gone, links to none: never the default port", () => {
	const empty = mkdtempSync(join(tmpdir(), "gbench-home-hub-"));
	const gone = homeWithHub(2 ** 22 + 12_345);
	try {
		expect(homeHubUrlOf(empty, {})).toBeUndefined();
		expect(homeHubUrlOf(gone, {})).toBeUndefined();
	} finally {
		rmSync(empty, { recursive: true, force: true });
		rmSync(gone, { recursive: true, force: true });
	}
});

test("T121: a home of its own (a test's GBENCH_HOME) starts an index only on the port GBENCH_PORT names, never 4174", () => {
	const home = homeWithHub(process.pid);
	try {
		expect(hubSkipped({ GBENCH_HOME: home })).toBe(true);
		expect(homeHubUrlOf(home, { GBENCH_HOME: home })).toBeUndefined();
		const own = { GBENCH_HOME: home, GBENCH_PORT: "47861" };
		expect(hubSkipped(own)).toBe(false);
		expect(homeHubUrlOf(home, own)).toBe("http://localhost:47861/");
		// the person's own home keeps its default
		expect(hubSkipped({})).toBe(false);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});
