// Who uses the bench, what a stop would cut, and what is attached by itself: one checkout as before, several by name.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { briefVerb } from "../discovery";
import { scratchRepository } from "../lib/git-fixture";
import { Records } from "../records";
import { Checkouts } from "./checkouts";
import { serveAgent } from "./fixtures/agent-server";
import type { InstanceContext } from "./verb-routes";

const server = serveAgent("agent");
const shown = server.url.replace("127.0.0.1", "localhost");
afterAll(() => server.stop());

function project() {
	const home = mkdtempSync(join(tmpdir(), "gbench-in-use-"));
	const folders = ["one", "two"].map((name) => join(home, name));
	for (const folder of folders) mkdirSync(folder);
	const [one, two] = folders as [string, string];
	const clock = () => new Date("2026-12-01T00:00:00Z");
	const records = Records.open(one, { home, clock });
	const page = (): InstanceContext => ({
		folder: one,
		clock,
		authHeader: undefined,
		records,
		defaultServers: [server.url],
		runningServers: async () => [{ urls: [shown, server.url] }],
	});
	const started: string[] = [];
	const make = () =>
		new Checkouts(page(), (context) => {
			started.push(context.folder);
			return {
				stop: () => started.push(`stopped ${context.folder}`),
				startAttached: Promise.resolve(),
			};
		});
	return { one, two, records, started, make };
}

const brief = (checkouts: Checkouts, folder: string) =>
	checkouts.answer(folder, "brief", (context) =>
		briefVerb(context, { verb: "brief", args: [], flags: {}, folder }),
	);

test("alone, a checkout attaches the default server by itself; a second one is told its name and whose it is", async () => {
	const { one, two, make } = project();
	const discover = process.env.GBENCH_NO_DISCOVER;
	delete process.env.GBENCH_NO_DISCOVER;
	try {
		const checkouts = make();
		expect((await brief(checkouts, one)).text).toContain(shown);
		expect(checkouts.ownerOf(shown)).toBe(one);
		const told = await brief(checkouts, two);
		expect(told.text).toContain(`${shown} runs too, attached from ${one}`);
		expect(told.next.join()).not.toContain(shown);
		const [, second] = checkouts.contexts();
		expect(second?.records.servers.list()).toHaveLength(1);
		const ofTwo = checkouts.contexts().find((each) => each.folder === two);
		expect(ofTwo?.records.servers.list()).toEqual([]);
	} finally {
		if (discover !== undefined) process.env.GBENCH_NO_DISCOVER = discover;
	}
});

test("with several in use, a server no one attached is named, never attached", async () => {
	const { one, two, make } = project();
	const discover = process.env.GBENCH_NO_DISCOVER;
	delete process.env.GBENCH_NO_DISCOVER;
	try {
		const checkouts = make();
		checkouts.resume(one);
		checkouts.resume(two);
		const told = await brief(checkouts, two);
		expect(told.next.at(-1)).toBe(`gbench attach ${shown}`);
		for (const { records } of checkouts.contexts())
			expect(records.servers.list()).toEqual([]);
	} finally {
		if (discover !== undefined) process.env.GBENCH_NO_DISCOVER = discover;
	}
});

test("a command in progress is a use; only what a stop would cut holds a replacement back", async () => {
	const { one, two, make } = project();
	const checkouts = make();
	let end = () => {};
	const going = new Promise<void>((done) => {
		end = done;
	});
	const waiting = checkouts.answer(one, "wait", () => going);
	expect(checkouts.sending()).toEqual([]);
	expect(checkouts.leave(two)).toEqual([
		{ folder: one, why: "a command in progress" },
	]);
	const sending = checkouts.answer(two, "resend", () => going);
	expect(checkouts.sending()).toEqual([two]);
	end();
	await Promise.all([waiting, sending]);
	expect(checkouts.sending()).toEqual([]);
	expect(checkouts.leave(two)).toEqual([]);
	// work that goes on past its answer counts until it ends
	let finish = () => {};
	await checkouts.answer(one, "resend", async (context) => {
		context.holdFor?.(
			new Promise<void>((done) => {
				finish = done;
			}),
		);
	});
	expect(checkouts.sending()).toEqual([one]);
	finish();
	await Bun.sleep(1);
	expect(checkouts.sending()).toEqual([]);
});

test("the checkouts in use outlive a replacement, not a stop; a removed one is let go", async () => {
	const { one, two, started, make } = project();
	const first = make();
	first.resume(one);
	first.resume(two);
	started.length = 0;
	const replacing = make();
	replacing.resume(two);
	expect(started).toEqual([one, two]);
	expect(replacing.several()).toBe(true);
	rmSync(one, { recursive: true });
	expect(replacing.several()).toBe(false);
	expect(started).toContain(`stopped ${one}`);
	replacing.leaveAll();
	started.length = 0;
	make().resume(two);
	expect(started).toEqual([two]);
});

test("a graph one checkout's server lost is up elsewhere while another's has it; alone, or once both lost it, it is not", () => {
	const { one, two, make } = project();
	const checkouts = make();
	checkouts.resume(one);
	const give = (folder: string, state: "up" | "cant-reach") =>
		checkouts
			.contexts()
			.find((each) => each.folder === folder)
			?.records.graphs.upsert({
				graphId: "agent",
				url: `http://${folder === one ? 1 : 2}`,
				language: "js",
				state,
			});
	give(one, "up");
	expect(checkouts.isUpElsewhere(one, "agent")).toBe(false);
	checkouts.resume(two);
	give(two, "up");
	expect(checkouts.isUpElsewhere(one, "agent")).toBe(true);
	give(two, "cant-reach");
	expect(checkouts.isUpElsewhere(one, "agent")).toBe(false);
	give(two, "up");
	// a checkout that stopped using the bench counts for nothing, whatever its rows say
	checkouts.leaveAll();
	checkouts.resume(one);
	expect(checkouts.isUpElsewhere(one, "agent")).toBe(false);
});

test("the page's Record button acts on every checkout in use", async () => {
	const { one, two, make } = project();
	const checkouts = make();
	checkouts.resume(one);
	checkouts.resume(two);
	expect(checkouts.recording()).toEqual({ on: false });
	const [first = "", second = ""] = checkouts
		.contexts()
		.map(({ folder }) => basename(folder));
	checkouts.contexts()[0]?.records.recordings.start();
	// T26: each named, so the page says which record and which do not
	expect(checkouts.recording()).toEqual({
		on: false,
		partly: {
			on: 1,
			of: 2,
			checkouts: [
				{ name: first, on: true },
				{ name: second, on: false },
			],
		},
	});
	checkouts.record(true);
	expect(checkouts.recording().on).toBe(true);
	checkouts.record(false);
	expect(checkouts.recording()).toEqual({ on: false });
});

test("the page names the project by its repository, its first checkout's worktree gone", () => {
	const { scratch, main, worktree } = scratchRepository();
	const draft = worktree("draft-fixtures");
	const clock = () => new Date("2026-12-01T00:00:00Z");
	rmSync(draft, { recursive: true, force: true });
	const records = Records.open(draft, { home: join(scratch, "home"), clock });
	const page: InstanceContext = {
		folder: draft,
		clock,
		authHeader: undefined,
		records,
	};
	const checkouts = new Checkouts(page, () => ({
		stop: () => undefined,
		startAttached: Promise.resolve(),
	}));
	checkouts.resume(main);
	expect(records.project.name).toBe("app");
});

test("a run the bench follows, not ended, holds a replacement back as a line under way does (V1-6)", async () => {
	const { one, records, make } = project();
	const checkouts = make();
	checkouts.resume(one);
	const run = { graphId: "agent", name: "r1" };
	records.runs.create({
		...run,
		threadId: "t1",
		runId: "lg-run-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: one,
		commit: "",
		startedAt: "2026-12-01T00:00:00Z",
	});
	records.runs.update(run, { status: "running" } as never);
	expect(checkouts.sending()).toEqual([one]);
	records.runs.update(run, { status: "success" } as never);
	expect(checkouts.sending()).toEqual([]);
});
