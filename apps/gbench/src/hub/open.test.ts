// Opening a project from the index (index slice #1242 §4.2, prototype index-opening): running redirects; stopped answers
// its opening page at once, its bench started by that page's POST (no GET starts anything, T98), one start for every tab; gone goes back to the index with a note,
// unknown is 404, a bench that cannot start says why and what to do.
import { expect, test } from "bun:test";
import { InstanceBusy, InstanceSending } from "../instance";
import { RecordsTooNew } from "../records";
import {
	type ActionDeps,
	openProject,
	openState,
	startOpening,
} from "./hub-actions";
import { openUrlOf, placeUrlOf } from "./hub-record";
import { serveHubPage } from "./hub-server";
import { forgetSizes } from "./projects";
import { testHome } from "./test-homes";

const deps = (over: Partial<ActionDeps> = {}): ActionDeps => ({
	answers: async (record) => record.pid === 111,
	start: async () => "http://localhost:47999/",
	purge: async () => {
		throw new Error("not used");
	},
	...over,
});

test("running → its page; stopped → its opening page, its start begun by the page's POST, told when it answers; gone → index note; unknown → 404", async () => {
	forgetSizes();
	const home = testHome();
	const running = home.project("alpha", { pid: 111, port: 47_201 });
	const stopped = home.project("beta", { pid: null });
	const gone = home.project("gamma", { gone: true });
	const started: string[] = [];
	let answer = (_: string) => {};
	const d = deps({
		start: (folder) => {
			started.push(folder);
			return new Promise((done) => {
				answer = done;
			});
		},
	});
	expect(await openProject(home.benchHome, running.key, d)).toEqual({
		redirect: "http://localhost:47201/",
	});
	const opened = await openProject(home.benchHome, stopped.key, d);
	expect(opened).toMatchObject({
		opening: { key: stopped.key, folder: stopped.folder },
	});
	expect(started).toEqual([]);
	const begun = startOpening(home.benchHome, stopped.key, d);
	expect(begun).toMatchObject({ starting: true });
	const since = "since" in begun ? begun.since : "";
	expect(openState(stopped.key)).toEqual({ starting: true, since });
	// a second tab's page shows the start under way, and joins it
	expect(await openProject(home.benchHome, stopped.key, d)).toMatchObject({
		opening: { since },
	});
	expect(startOpening(home.benchHome, stopped.key, d)).toEqual(begun);
	expect(started).toEqual([stopped.folder]);
	answer("http://localhost:47202/");
	await Bun.sleep(0);
	expect(openState(stopped.key)).toEqual({ url: "http://localhost:47202/" });
	expect(await openProject(home.benchHome, gone.key, d)).toEqual({
		redirect: `/?note=folder-gone:${gone.key}`,
	});
	expect(await openProject(home.benchHome, "nope", d)).toEqual({
		notFound: "no project nope",
	});
	expect(startOpening(home.benchHome, "nope", d)).toEqual({
		notFound: "no project nope to start",
	});
	expect(startOpening(home.benchHome, gone.key, d)).toMatchObject({
		notFound: expect.any(String),
	});
});

test("a bench that cannot start says why, and what to do by why: none where nothing helps", async () => {
	forgetSizes();
	const home = testHome();
	const failedWith = async (error: Error) => {
		const stopped = home.project(`p${Math.random()}`.slice(0, 8), {
			pid: null,
		});
		startOpening(
			home.benchHome,
			stopped.key,
			deps({ start: () => Promise.reject(error) }),
		);
		await Bun.sleep(0);
		return openState(stopped.key);
	};
	const busy = new InstanceBusy(4120, 47_130);
	expect(await failedWith(busy)).toEqual({
		failed: busy.message,
		next: "open it again once it is done",
	});
	expect(await failedWith(new RecordsTooNew("r.sqlite"))).toMatchObject({
		next: "update gbench, then open it again",
	});
	expect(await failedWith(new InstanceSending(["C:\\x"]))).toMatchObject({
		next: "open it again once it is done",
	});
	expect(await failedWith(new Error("the instance did not start"))).toEqual({
		failed: "the instance did not start",
	});
	expect(openState("never")).toEqual({
		notFound: "no start of never: open it from the index",
	});
});

test("the page line's link is the index's for that project: the key the index opens it by", () => {
	forgetSizes();
	const home = testHome();
	const project = home.project("delta", { pid: null });
	expect(openUrlOf("http://localhost:4174/", project.folder)).toBe(
		`http://localhost:4174/open/${project.key}`,
	);
});

test("a place's link wakes a stopped bench and keeps its place; another home's index, on the same port since, refuses it", async () => {
	forgetSizes();
	const [own, other] = [testHome(), testHome()];
	const project = own.project("epsilon", { pid: null });
	// the same folder, known to both homes
	other.project("epsilon", { pid: null });
	const started: string[] = [];
	const served = (benchHome: string, port = 0) =>
		serveHubPage({
			benchHome,
			port,
			deps: deps({
				start: async (folder) => {
					started.push(folder);
					return "http://localhost:47203/";
				},
			}),
			onStopAsked: () => {},
		});
	const index = served(own.benchHome);
	const link = placeUrlOf(
		`http://localhost:${index.port}/`,
		project.folder,
		own.benchHome,
		"exp:1/compare:3/p2",
	);
	expect(link).toEndWith("#exp:1/compare:3/p2");
	const askedAt = performance.now();
	const opened = await fetch(link.replace("localhost", "127.0.0.1"), {
		redirect: "manual",
	});
	// the page at once, the project written in; nothing started by the GET
	expect(opened.status).toBe(200);
	expect(performance.now() - askedAt).toBeLessThan(2_000);
	const page = await opened.text();
	const written = JSON.parse(
		/<script id="opening" type="application\/json">(.*?)<\/script>/.exec(
			page,
		)?.[1] ?? "{}",
	);
	expect(written).toMatchObject({ key: project.key, folder: project.folder });
	expect(written.limitMs).toBeGreaterThan(20_000);
	expect(started).toEqual([]);
	// the opening page's POST begins it
	const begun = await fetch(
		`http://127.0.0.1:${index.port}/api/open/${project.key}`,
		{
			method: "POST",
			headers: { "content-type": "application/json" },
			body: "{}",
		},
	);
	expect(begun.status).toBe(200);
	expect(started).toEqual([project.folder]);
	await Bun.sleep(0);
	const state = await fetch(
		`http://127.0.0.1:${index.port}/api/open/${project.key}`,
	);
	expect(await state.json()).toEqual({ url: "http://localhost:47203/" });
	const port = index.port as number;
	await index.stop(true);
	const taken = served(other.benchHome, port);
	const refused = await fetch(link.replace("localhost", "127.0.0.1"), {
		redirect: "manual",
	});
	expect(refused.status).toBe(404);
	expect(await refused.text()).toContain("of another home of the bench");
	expect(started).toHaveLength(1);
	await taken.stop(true);
});

test("an open never sizes the home: a running bench's page at once, however large its home", async () => {
	forgetSizes();
	const home = testHome();
	const running = home.project("zeta", { pid: 111, port: 47_204 });
	const sized: string[] = [];
	const d = deps({
		sizeOf: (dir) => {
			sized.push(dir);
			return 0;
		},
	});
	expect(await openProject(home.benchHome, running.key, d)).toEqual({
		redirect: "http://localhost:47204/",
	});
	expect(sized).toEqual([]);
});

/** Whether this machine has an IPv6 loopback, where a browser takes `localhost` first. */
const hasIpv6Loopback = (() => {
	try {
		void Bun.serve({
			hostname: "::1",
			port: 0,
			fetch: () => new Response(),
		}).stop(true);
		return true;
	} catch {
		return false;
	}
})();

for (const address of ["127.0.0.1", "[::1]"])
	test.skipIf(address === "[::1]" && !hasIpv6Loopback)(
		`OP-1: opened on ${address}, the opening page's every script and stylesheet is served there`,
		async () => {
			forgetSizes();
			const home = testHome();
			const project = home.project("iota", { pid: null });
			const index = serveHubPage({
				benchHome: home.benchHome,
				port: 0,
				deps: deps(),
				onStopAsked: () => {},
			});
			const at = `http://${address}:${index.port}`;
			try {
				const page = await (await fetch(`${at}/open/${project.key}`)).text();
				const assets = [
					...page.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g),
				].map(([, path = ""]) => new URL(path, `${at}/open/`).href);
				expect(assets.some((each) => each.endsWith(".js"))).toBe(true);
				expect(assets.some((each) => each.endsWith(".css"))).toBe(true);
				const statuses = await Promise.all(
					assets.map(async (each) => [each, (await fetch(each)).status]),
				);
				expect(statuses).toEqual(assets.map((each) => [each, 200]));
			} finally {
				await index.stop(true);
			}
		},
	);

test("the opening page is read from the hub's own address, never from the request's Host (a rebinding page's HTML never served)", async () => {
	forgetSizes();
	const home = testHome();
	const project = home.project("theta", { pid: null });
	const decoy = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Response("<html><head></head><body>REBOUND</body></html>"),
	});
	const index = serveHubPage({
		benchHome: home.benchHome,
		port: 0,
		deps: deps({ start: async () => "http://localhost:47203/" }),
		onStopAsked: () => {},
	});
	const opened = await fetch(
		`http://127.0.0.1:${index.port}/open/${project.key}`,
		{ redirect: "manual", headers: { host: `127.0.0.1:${decoy.port}` } },
	);
	const page = await opened.text();
	expect(opened.status).toBe(200);
	expect(page).not.toContain("REBOUND");
	expect(page).toContain('<script id="opening"');
	await index.stop(true);
	await decoy.stop(true);
});

test("W-11: a running bench with an experiment under way lands on it, a link's own place still first; with none, its page as before", async () => {
	forgetSizes();
	const home = testHome();
	const running = home.project("alpha", { pid: 111, port: 47_203 });
	const under = deps({ runningExperiment: () => 3 });
	expect(await openProject(home.benchHome, running.key, under)).toEqual({
		redirect: "http://localhost:47203/?at=exp%3A3",
	});
	expect(
		await openProject(
			home.benchHome,
			running.key,
			deps({ runningExperiment: () => undefined }),
		),
	).toEqual({ redirect: "http://localhost:47203/" });
	// with no records the index reads none under way
	expect(await openProject(home.benchHome, running.key, deps())).toEqual({
		redirect: "http://localhost:47203/",
	});
});

test("a stopped bench with an experiment under way lands on it too, once started; with none, its page", async () => {
	forgetSizes();
	const home = testHome();
	const startedAt = async (runningExperiment: () => number | undefined) => {
		const { key } = home.project(`p${Math.random()}`.slice(0, 8), {
			pid: null,
		});
		startOpening(home.benchHome, key, deps({ runningExperiment }));
		await Bun.sleep(0);
		return openState(key);
	};
	expect(await startedAt(() => 3)).toEqual({
		url: "http://localhost:47999/?at=exp%3A3",
	});
	expect(await startedAt(() => undefined)).toEqual({
		url: "http://localhost:47999/",
	});
});
