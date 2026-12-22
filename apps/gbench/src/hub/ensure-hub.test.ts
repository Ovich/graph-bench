// Starting and joining the hub (index slice #1242 §4.4, §9): absent starts, equal and newer join, older is replaced,
// a held port or another home's index never fails the verb, a racing hub loses on EADDRINUSE, the exempt verbs start none.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GBENCH_VERSION } from "../lib/version";
import {
	ensureHub,
	hubSkipped,
	hubState,
	startsHub,
	stopHub,
} from "./ensure-hub";
import { serveHubPage } from "./hub-server";

const servers: { stop: (force?: boolean) => unknown }[] = [];
afterEach(() => {
	for (const server of servers.splice(0)) server.stop(true);
});

function freePort(): number {
	const probe = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Response(""),
	});
	const port = probe.port as number;
	probe.stop(true);
	return port;
}

/** A stand-in hub answering the ping with a version and a home; its stop route stops it. */
function fakeHub(port: number, version: string, home: string, build?: string) {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port,
		routes: {
			"/_hub/ping": () => Response.json({ version, pid: 1, home, build }),
			"/_hub/stop": {
				POST: () => {
					setTimeout(() => server.stop(true), 10);
					return Response.json({ stopping: true });
				},
			},
		},
		fetch: () => new Response("not found", { status: 404 }),
	});
	servers.push(server);
	return server;
}

const benchHome = () => mkdtempSync(join(tmpdir(), "gbench-ensure-"));

test("absent: starts it detached and waits for its ping", async () => {
	const port = freePort();
	const home = benchHome();
	const spawned: number[] = [];
	const outcome = await ensureHub({
		benchHome: home,
		port,
		listeningPid: () => null,
		spawn: (p) => {
			spawned.push(p);
			fakeHub(p, GBENCH_VERSION, home);
			return 42;
		},
	});
	expect(outcome).toEqual({ url: `http://localhost:${port}/` });
	expect(spawned).toEqual([port]);
});

test("equal and newer are joined; older is stopped and started again", async () => {
	const home = benchHome();
	for (const version of [GBENCH_VERSION, "99.0.0"]) {
		const port = freePort();
		fakeHub(port, version, home);
		let spawned = 0;
		const outcome = await ensureHub({
			benchHome: home,
			port,
			listeningPid: () => null,
			spawn: () => ++spawned,
		});
		expect(outcome).toEqual({ url: `http://localhost:${port}/` });
		expect(spawned).toBe(0);
	}
	const port = freePort();
	fakeHub(port, "0.0.1", home);
	let replaced = 0;
	const outcome = await ensureHub({
		benchHome: home,
		port,
		listeningPid: () => null,
		spawn: (p) => {
			replaced++;
			fakeHub(p, GBENCH_VERSION, home);
			return 7;
		},
	});
	expect(outcome).toEqual({ url: `http://localhost:${port}/` });
	expect(replaced).toBe(1);
});

test("a dev CLI replaces an equal-version hub of another build; a release CLI or the same build joins", async () => {
	const home = benchHome();
	const run = async (
		hubBuild: string | undefined,
		cliBuild: string | undefined,
	) => {
		const port = freePort();
		fakeHub(port, GBENCH_VERSION, home, hubBuild);
		let spawned = 0;
		await ensureHub({
			benchHome: home,
			port,
			build: cliBuild ?? "",
			listeningPid: () => null,
			spawn: (p) => {
				spawned++;
				fakeHub(p, GBENCH_VERSION, home, cliBuild);
				return 7;
			},
		});
		return spawned;
	};
	expect(await run("old", "new")).toBe(1);
	expect(await run("same", "same")).toBe(0);
	expect(await run("old", undefined)).toBe(0);
});

test("a held port, or another home's index, never fails the verb", async () => {
	const port = freePort();
	const other = Bun.serve({
		hostname: "127.0.0.1",
		port,
		fetch: () => new Response("x", { status: 404 }),
	});
	servers.push(other);
	let spawned = 0;
	expect(
		await ensureHub({
			benchHome: benchHome(),
			port,
			listeningPid: () => 1234,
			spawn: () => ++spawned,
		}),
	).toEqual({ unavailable: `port ${port} held by pid 1234` });
	expect(spawned).toBe(0);
	const port2 = freePort();
	fakeHub(port2, GBENCH_VERSION, "/somewhere/else");
	expect(
		await ensureHub({
			benchHome: benchHome(),
			port: port2,
			listeningPid: () => null,
			spawn: () => ++spawned,
		}),
	).toEqual({
		unavailable: `port ${port2} serves the index of /somewhere/else`,
	});
	expect(spawned).toBe(0);
});

test("a racing second hub cannot listen: EADDRINUSE", () => {
	const port = freePort();
	const first = Bun.serve({
		hostname: "127.0.0.1",
		port,
		fetch: () => new Response(""),
	});
	servers.push(first);
	expect(() =>
		serveHubPage({
			benchHome: benchHome(),
			port,
			deps: {
				answers: async () => false,
				start: async () => "",
				purge: async () => {
					throw new Error("unused");
				},
			},
			onStopAsked: () => undefined,
		}),
	).toThrow();
});

test("hub stop: stopped, then not running", async () => {
	const port = freePort();
	const home = benchHome();
	fakeHub(port, GBENCH_VERSION, home);
	expect(await stopHub({ benchHome: home, port })).toBe("stopped");
	expect(await stopHub({ benchHome: home, port })).toBe("not running");
});

test("the exempt verbs never start it; CI and GBENCH_NO_HUB start none", () => {
	for (const verb of ["hub", "projects", "doctor"])
		expect(startsHub(verb)).toBe(false);
	for (const verb of ["", "run", "show", "purge", "record"])
		expect(startsHub(verb)).toBe(true);
	expect(hubSkipped({ CI: "true" })).toBe(true);
	expect(hubSkipped({ GBENCH_NO_HUB: "1" })).toBe(true);
	expect(hubSkipped({})).toBe(false);
});

test("T121: doctor never says another home's index as this one's: the port and whose it is, no link", async () => {
	const port = freePort();
	fakeHub(port, GBENCH_VERSION, "/somewhere/else");
	expect(
		await hubState({ benchHome: benchHome(), port, listeningPid: () => null }),
	).toEqual({ running: false, otherHome: "/somewhere/else", port });
	const home = benchHome();
	const own = freePort();
	fakeHub(own, GBENCH_VERSION, home);
	expect(
		await hubState({ benchHome: home, port: own, listeningPid: () => null }),
	).toMatchObject({ running: true, url: `http://localhost:${own}/` });
});
