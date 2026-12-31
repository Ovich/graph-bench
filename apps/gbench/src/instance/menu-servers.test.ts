// The app among the servers of the menu, over a project's checkouts: every checkout's hook writes the project's one
// folder, and the app runs only where a hooked process of that checkout does.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { captureHookPaths } from "../capture/reading/hook-build";
import { useScratchBenchHome } from "../lib/bench-home.fixture";
import { scratchRepository } from "../lib/git-fixture";
import { Records } from "../records";
import { serversOfAll } from "./menu-servers";

useScratchBenchHome();
const discovery = { assistantOf: () => undefined };
const ends: (() => void)[] = [];
afterAll(() => {
	for (const end of ends) end();
});

function appRunFromTwo() {
	const { scratch, main, worktree } = scratchRepository();
	const attached = [main, worktree("fix-refunds")].map((folder) => {
		const records = Records.open(folder, {
			home: scratch,
			clock: () => new Date(),
		});
		ends.push(() => records.close());
		records.graphs.upsert({
			graphId: "orders",
			url: "app:",
			language: "js",
			state: "up",
		});
		return { records, discovery };
	});
	const [{ records }, other] = attached as [
		(typeof attached)[0],
		(typeof attached)[0],
	];
	const running = (of = attached) =>
		Object.fromEntries(
			serversOfAll({ records, attached: of }).map((server) => [
				server.checkout?.name ?? "alone",
				server.isAppRunning,
			]),
		);
	return {
		attached,
		captureFolder: records.project.captureFolder,
		worktree: other.records.project.folder,
		main,
		running,
	};
}

test("the app run from one checkout is running there alone, by its capture file; no process, nowhere", () => {
	const { attached, captureFolder, worktree, running } = appRunFromTwo();
	expect(running()).toEqual({ main: false, "fix-refunds": false });
	mkdirSync(captureFolder, { recursive: true });
	// this test's own process as the hooked app
	const file = join(captureFolder, `${process.pid}.jsonl`);
	writeFileSync(
		file,
		`${JSON.stringify({ t: Date.now(), pid: process.pid, type: "status", phase: "load", runtime: "node v22", hook: "source", cwd: join(worktree, "packages", "graph") })}\n`,
	);
	expect(running()).toEqual({ main: false, "fix-refunds": true });
	// one checkout uses the bench: its app is the project's, wherever it runs
	expect(running(attached.slice(0, 1))).toEqual({ alone: true });
	rmSync(file);
	expect(running()).toEqual({ main: false, "fix-refunds": false });
});

test("an app that has kept no call yet is placed by its load mark; one of an older hook, that doesn't say, in the project's folder", () => {
	const { captureFolder, worktree, running } = appRunFromTwo();
	const loaded = join(dirname(dirname(captureHookPaths().nodeHook)), "loaded");
	mkdirSync(loaded, { recursive: true });
	const mark = join(loaded, String(process.pid));
	ends.push(() => rmSync(mark, { force: true }));
	const ran = `${process.pid} ${Math.round(Date.now() - process.uptime() * 1000)} ${captureFolder}`;
	writeFileSync(mark, `${ran}\n${worktree}`);
	expect(running()).toEqual({ main: false, "fix-refunds": true });
	writeFileSync(mark, ran);
	expect(running()).toEqual({ main: true, "fix-refunds": false });
	rmSync(mark);
});

/** This test's own process as an app a `gbench record` started in `folder`, and has made no call yet. */
function idleAppIn(folder: string, captureFolder: string) {
	const loaded = join(dirname(dirname(captureHookPaths().nodeHook)), "loaded");
	mkdirSync(loaded, { recursive: true });
	const mark = join(loaded, String(process.pid));
	const stop = () => rmSync(mark, { force: true });
	ends.push(stop);
	writeFileSync(
		mark,
		`${process.pid} ${Math.round(Date.now() - process.uptime() * 1000)} ${captureFolder}\n${folder}`,
	);
	return stop;
}

test("an app that runs and was never recorded is running with no graph, in its own checkout alone, and is gone when it stops", () => {
	const { attached, captureFolder, worktree, main, running } = appRunFromTwo();
	for (const { records } of attached) records.graphs.remove("orders");
	expect(running()).toEqual({});
	const stop = idleAppIn(worktree, captureFolder);
	expect(running()).toEqual({ "fix-refunds": true });
	stop();
	expect(running()).toEqual({});
	// the project's one checkout
	const alone = attached.slice(0, 1);
	const stopAlone = idleAppIn(main, captureFolder);
	expect(running(alone)).toEqual({ alone: true });
	stopAlone();
	expect(running(alone)).toEqual({});
});

test("a server that answers is the hooked process itself: no app beside it; one that is stopped hides none", () => {
	const { attached, captureFolder, main, running } = appRunFromTwo();
	const [{ records }] = attached as [(typeof attached)[0]];
	records.graphs.remove("orders");
	const alone = attached.slice(0, 1);
	const stop = idleAppIn(main, captureFolder);
	const server = {
		url: "http://localhost:2025",
		language: "js",
		attachedBy: "probe",
	} as const;
	records.servers.upsert({ ...server, state: "up" });
	expect(running(alone)).toEqual({ alone: undefined });
	records.servers.upsert({ ...server, state: "cant-reach" });
	expect(
		serversOfAll({ records, attached: alone }).map(({ url }) => url),
	).toEqual(["app:", server.url]);
	stop();
});
