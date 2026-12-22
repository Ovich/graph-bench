// Whose a dev server is: its process's command line says the folder it serves, the caller's checkout takes its own and no
// other's. Only the processes this file starts are read: their command lines hold the scratch folder's name.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { devServer } from "../instance/fixtures/dev-server-process";
import { git, scratchRepository } from "../lib/git-fixture";
import {
	listeners,
	namedByLocalhost,
	ownServers,
	runningServers,
	serverOf,
	sharedFolderLines,
	startPort,
} from "./running-servers";

const started: { stop(): Promise<void> }[] = [];
afterAll(() => Promise.all(started.map((each) => each.stop())));

async function serve(folder: string, port?: number) {
	const server = await devServer(folder, "agent", port);
	started.push(server);
	return server;
}

test("a dev server's command line says its port and folder, as each CLI and system writes it; another program's says nothing", () => {
	const entry = "node_modules/@langchain/langgraph-api/dist/cli/entrypoint.mjs";
	const settings = (cwd: string) =>
		JSON.stringify({ port: 2034, host: "localhost", cwd, http: {} });
	expect(
		serverOf(
			`"C:\\node.exe" ${entry} 7 "${settings("C:\\my app\\graph").replaceAll('"', '\\"')}"`,
		),
	).toEqual({ port: 2034, folder: "C:\\my app\\graph", reloads: false });
	expect(serverOf(`node ${entry} 7 ${settings("/home/a b/graph")}`)).toEqual({
		port: 2034,
		folder: "/home/a b/graph",
		reloads: false,
	});
	// T29: JS's watcher, `tsx watch` over the same entrypoint and settings, says the server reloads
	expect(
		serverOf(
			`node /p/tsx/dist/cli.mjs watch --clear-screen=false --import x ${entry} 7 ${settings("/g")}`,
		)?.reloads,
	).toBe(true);
	expect(
		serverOf(
			`C:\\app\\python.exe "C:\\app\\langgraph.exe" dev --debug-port 5678 --port 2031 --config "C:\\my app\\langgraph.json" --no-browser`,
		),
	).toEqual({
		port: 2031,
		config: "C:\\my app\\langgraph.json",
		reloads: true,
	});
	expect(serverOf("python3 -m langgraph_cli dev --no-reload")).toEqual({
		port: Number.NaN,
		config: "langgraph.json",
		reloads: false,
	});
	expect(serverOf("bun main.ts --serve /home/langgraph-app")).toBeUndefined();
	expect(serverOf("node langgraph-api/build.mjs")).toBeUndefined();
});

test("each checkout's server is its own, a worktree kept inside the main one too, whatever the port", async () => {
	const { scratch, main } = scratchRepository();
	const inside = join(main, ".claude", "worktrees", "fix");
	git(main, "worktree", "add", "-q", "-b", "fix", inside);
	const graph = join("packages", "graph");
	for (const checkout of [main, inside])
		writeFileSync(join(checkout, graph, "langgraph.json"), '{"graphs":{}}');
	const ofMain = await serve(join(main, graph));
	const ofInside = await serve(join(inside, graph));
	const other = join(scratch, "not-git");
	mkdirSync(other);
	const ofOther = await serve(other);
	const read = (listening?: ReturnType<typeof listeners>) =>
		runningServers(basename(scratch), listening);
	// one reading of what listens, held: whatever else on the machine starts or stops meanwhile
	const now = await listeners();
	const running = await read(Promise.resolve(now));
	expect(running.map((each) => each.urls[0]).sort()).toEqual(
		[ofMain.url, ofInside.url, ofOther.url].sort(),
	);
	const own = (folder: string) =>
		ownServers(folder, running).map((each) => each.urls[0]);
	expect(own(main)).toEqual([ofMain.url]);
	expect(own(inside)).toEqual([ofInside.url]);
	// from the package itself, and from another folder of the same checkout
	expect(own(join(main, graph))).toEqual([ofMain.url]);
	expect(own(join(main, "docs"))).toEqual([]);
	expect(own(other)).toEqual([ofOther.url]);
	// read again only when what listens changed
	expect(await read(Promise.resolve(now))).toBe(running);
	await ofOther.stop();
	expect((await read()).map((each) => each.urls[0])).not.toContain(ofOther.url);
}, 60_000);

test("localhost names a server only where it reaches that one: two processes at the two loopbacks of one port keep theirs", async () => {
	const { main } = scratchRepository();
	const alone = await serve(main);
	const literal = alone.url.replace("localhost", "127.0.0.1");
	expect(await namedByLocalhost([literal, alone.url])).toEqual([alone.url]);
	// loopback-guard: ::1, the other loopback
	const other = Bun.serve({
		hostname: "::1",
		port: Number(new URL(alone.url).port),
		fetch: () => new Response("another server"),
	});
	try {
		expect(await namedByLocalhost([literal])).toEqual([literal]);
	} finally {
		other.stop(true);
	}
}, 30_000);

test("a start command's port: the checkout's own, else the usual one; never another checkout's, nor one listened on", async () => {
	// nothing else of the machine listens here: what the rule takes is only what it is given
	const of = (own: string[], elsewhere: string[]) =>
		startPort(
			{ list: () => own.map((url) => ({ url })), elsewhere: () => elsewhere },
			Promise.resolve([]),
		);
	expect(await startPort(undefined, Promise.resolve([]))).toBe(2024);
	expect(await of([], ["http://localhost:2024", "http://[::1]:2025"])).toBe(
		2026,
	);
	expect(await of(["http://localhost:2034"], ["http://localhost:2024"])).toBe(
		2034,
	);
	expect(await of(["app:"], [])).toBe(2024);
	const discover = process.env.GBENCH_NO_DISCOVER;
	delete process.env.GBENCH_NO_DISCOVER;
	try {
		const { main } = scratchRepository();
		const { url } = await serve(main);
		const port = Number(new URL(url).port);
		expect(
			await startPort({ list: () => [{ url }], elsewhere: () => [] }),
		).not.toBe(port);
	} finally {
		if (discover !== undefined) process.env.GBENCH_NO_DISCOVER = discover;
	}
}, 30_000);

test("T87: two servers on one folder are said once, as sharing its .langgraph_api/; servers on their own folders say nothing", () => {
	const at = (port: number, folder?: string) => ({
		urls: [`http://localhost:${port}`],
		...(folder ? { folder } : {}),
	});
	const shared = join("repo", "graph-server");
	expect(
		sharedFolderLines([
			at(2024, shared),
			at(2030, join("repo", "other")),
			at(2025, shared),
			at(2040),
		]),
	).toEqual([
		`http://localhost:2024 and http://localhost:2025 serve the same folder ${shared}: they share its .langgraph_api/, each rewriting its state files; stop all but one`,
	]);
	expect(sharedFolderLines([at(2024, shared), at(2040), at(2041)])).toEqual([]);
});
