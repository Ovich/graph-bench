// runs-cases-waves S20.2: a version's server and the original's stay up between two lines, until the experiment ends or
// another version takes the folder; one that died meanwhile is started again, said. Real servers, each a small stand-in.
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { useScratchBenchHome } from "../lib/bench-home.fixture";
import { processIsAlive } from "../lib/process-alive";
import { endProcessTree } from "../lib/process-tree";
import { Versions } from "../versions";
import { FILE, type Shop, shopWith } from "./shop.fixture";

setDefaultTimeout(90_000);
useScratchBenchHome();

const opened: Shop[] = [];
afterAll(async () => {
	for (const { context } of opened)
		await Versions.stop(Versions.at(context), "all").catch(() => {});
}, 60_000);

/** A shop replayed on servers of its own, its answers all the same, so nobody judges. */
async function shopOnServers(): Promise<Shop> {
	const shop = shopWith({ conversations: 6 });
	opened.push(shop);
	const server = join(
		import.meta.dir,
		"..",
		"versions",
		"fixtures",
		"fake-agent-server.ts",
	);
	writeFileSync(
		join(shop.folder, "gbench.json"),
		JSON.stringify({
			versions: { serve: `"${process.execPath}" "${server}" {port} answers` },
			replay: { shop: { requires: ["configurable.shop"] } },
		}),
	);
	delete shop.ways.sender;
	expect((await shop.start()).exit).toBe(0);
	return shop;
}

const pidOf = (shop: Shop, version: string) =>
	shop.records.versions.get(version)?.pid as number;
const areAlive = (...pids: number[]) => pids.map(processIsAlive);

test("the next line's replays go on the servers there are; another version takes the folder, the original's stays; the experiment ended, none is left", async () => {
	const shop = await shopOnServers();
	const made = shop.worktree("a", "Monday");
	expect((await shop.tryIt(made, { cases: "3" })).exit).toBe(0);
	const [original, first] = [pidOf(shop, "original"), pidOf(shop, "v1")];
	expect(areAlive(original, first)).toEqual([true, true]);
	expect((await shop.tryIt(made, { cases: "6" })).exit).toBe(0);
	expect([pidOf(shop, "original"), pidOf(shop, "v1")]).toEqual([
		original,
		first,
	]);

	const other = shop.worktree("b", "Tuesday");
	expect((await shop.tryIt(other, { cases: "3" })).exit).toBe(0);
	const second = pidOf(shop, "v2");
	expect(areAlive(original, first, second)).toEqual([true, false, true]);
	expect(pidOf(shop, "v1")).toBeUndefined();

	expect((await shop.finish()).exit).toBe(0);
	expect(areAlive(original, second)).toEqual([false, false]);
	expect(pidOf(shop, "original")).toBeUndefined();
});

test("a server that ended between two lines is started again, and said; another experiment opened, those of the first are stopped", async () => {
	const shop = await shopOnServers();
	const made = shop.worktree("a", "Monday");
	await shop.tryIt(made, { cases: "3" });
	const [original, first] = [pidOf(shop, "original"), pidOf(shop, "v1")];
	await endProcessTree(first);
	const said: string[] = [];
	shop.context.say = (line) => said.push(line);
	expect((await shop.tryIt(made, { cases: "6" })).exit).toBe(0);
	const again = pidOf(shop, "v1");
	expect(again).not.toBe(first);
	expect(areAlive(original, again)).toEqual([true, true]);
	expect(said).toContain(
		"v1: its server had ended since it was last used: started again",
	);

	const next = join(shop.folder, "next.yaml");
	writeFileSync(next, FILE.replace("arrives\n", "arrives, again\n"));
	expect((await shop.start({}, next)).exit).toBe(0);
	expect(shop.records.experiments.running()?.n).toBe(2);
	expect(areAlive(original, again)).toEqual([false, false]);
});

test("the servers stopped as no line used them: the next line starts them again and says so once", async () => {
	const shop = await shopOnServers();
	const made = shop.worktree("a", "Monday");
	await shop.tryIt(made, { cases: "3" });
	const kept = [pidOf(shop, "original"), pidOf(shop, "v1")];
	// a line typed while they are being stopped waits for it
	const stopping = Versions.stopServersUnused(shop.records);
	const said: string[] = [];
	shop.context.say = (line) => said.push(line);
	expect((await shop.tryIt(made, { cases: "6" })).exit).toBe(0);
	await stopping;
	expect(areAlive(...kept)).toEqual([false, false]);
	expect(areAlive(pidOf(shop, "original"), pidOf(shop, "v1"))).toEqual([
		true,
		true,
	]);
	expect(said.filter((line) => line.includes("started again"))).toEqual([
		"the versions' servers were stopped, no line had used them for a while: started again",
	]);
});
