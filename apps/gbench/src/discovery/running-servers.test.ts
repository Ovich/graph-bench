// Whose a dev server is: its process's command line says the folder it serves, the caller's checkout takes its own and no
// other's. Only the processes this file starts are read: their command lines hold the scratch folder's name.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { devServer } from "../instance/fixtures/dev-server-process";
import { git, scratchRepository } from "../lib/git-fixture";
import { ownServers, runningServers, serverOf } from "./running-servers";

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
	).toEqual({ port: 2034, folder: "C:\\my app\\graph" });
	expect(serverOf(`node ${entry} 7 ${settings("/home/a b/graph")}`)).toEqual({
		port: 2034,
		folder: "/home/a b/graph",
	});
	expect(
		serverOf(
			`C:\\app\\python.exe "C:\\app\\langgraph.exe" dev --debug-port 5678 --port 2031 --config "C:\\my app\\langgraph.json" --no-browser`,
		),
	).toEqual({ port: 2031, config: "C:\\my app\\langgraph.json" });
	expect(serverOf("python3 -m langgraph_cli dev --no-reload")).toEqual({
		port: Number.NaN,
		config: "langgraph.json",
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
	const read = () => runningServers(basename(scratch));
	const running = await read();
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
	expect(await read()).toBe(running);
	await ofOther.stop();
	expect((await read()).map((each) => each.urls[0])).not.toContain(ofOther.url);
}, 60_000);
