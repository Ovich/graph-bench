// runs-cases-waves S20.2: a version's server and the original's stay up between two lines, until the experiment ends or
// another version takes the folder; one that died meanwhile is started again, said. Real servers, each a small stand-in.
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { useScratchBenchHome } from "../lib/bench-home.fixture";
import { git } from "../lib/git-fixture";
import { processIsAlive } from "../lib/process-alive";
import { endProcessTree } from "../lib/process-tree";
import { Versions } from "../versions";
import { FILE, type Shop, shopWith } from "./shop.fixture";
import { tryVerbOf } from "./try-verb";
import { inOwnNumbers } from "./version-numbers";
import { nextVersionOn } from "./work-folder";

setDefaultTimeout(90_000);
useScratchBenchHome();

const opened: Shop[] = [];
afterAll(async () => {
	for (const { context } of opened)
		await Versions.stop(Versions.at(context), "all").catch(() => {});
}, 60_000);

/** A shop replayed on servers of its own, its answers all the same, so nobody judges. */
async function shopOnServers({ isEnvFileNamed = false } = {}): Promise<Shop> {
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
	if (isEnvFileNamed) {
		writeFileSync(
			join(shop.folder, "langgraph.json"),
			JSON.stringify({ graphs: { shop: "./shop.ts:shop" }, env: ".env" }),
		);
		git(shop.folder, "add", "langgraph.json");
		git(shop.folder, "commit", "-qm", "served");
	}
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
	shop.write(FILE.replace("arrives\n", "arrives, again\n"), next);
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

/** A line typed in a folder, as the CLI sends it: its first word resolved there, and as typed. */
const typedIn = async (
	shop: Shop,
	folder: string,
	typed: string,
	flags: Record<string, string>,
) => {
	const said: string[] = [];
	const answer = await inOwnNumbers(tryVerbOf(shop.ways))(
		{ ...shop.context, folder, say: (line) => said.push(line) },
		{ verb: "try", args: [resolve(folder, typed)], typed, flags, folder },
	);
	return { ...answer, said: said.join("\n") };
};

const envServed = (shop: Shop, version: string) => {
	const { records } = shop;
	const file = join(
		Versions.servedFolderOf(Versions.at(shop.context), version),
		".env",
	);
	expect(records.versions.get(version)?.pid).toBeDefined();
	return existsSync(file) ? readFileSync(file, "utf8") : undefined;
};

test("SH-1: lines typed in the work folder start proposed, by its path and by its commit, are served with the checkout's env file, on the servers its own lines keep", async () => {
	const shop = await shopOnServers({ isEnvFileNamed: true });
	writeFileSync(join(shop.folder, ".env"), "GATEWAY=here\n");
	await shop.start();
	const { line } = nextVersionOn(shop.context, "original");
	git(shop.folder, ...line.split(" ").slice(1));
	const work = resolve(shop.folder, "..", "shop-shop-work");
	shop.commit(work, "Monday");
	const only = "r1";

	const inside = await typedIn(shop, work, work, { only });
	expect([inside.exit, inside.said]).toEqual([
		0,
		expect.not.stringContaining("run without"),
	]);
	expect(envServed(shop, "v1")).toBe("GATEWAY=here\n");
	const first = pidOf(shop, "v1");
	const commit = git(work, "rev-parse", "--short=7", "HEAD");
	const lines = [
		await typedIn(shop, shop.folder, "../shop-shop-work", { only }),
		await typedIn(shop, work, commit, { only }),
		await typedIn(shop, shop.folder, commit, { only }),
	];
	expect(lines.map(({ exit }) => exit)).toEqual([0, 0, 0]);
	expect(lines.map(({ said }) => said).join()).not.toContain("started again");
	expect(pidOf(shop, "v1")).toBe(first);

	expect((await typedIn(shop, work, ".", { cases: "3" })).exit).toBe(0);
	expect(envServed(shop, "original")).toBe("GATEWAY=here\n");
	const original = pidOf(shop, "original");
	const more = await typedIn(shop, shop.folder, "v1", { cases: "4" });
	expect(more.exit).toBe(0);
	expect([pidOf(shop, "original"), pidOf(shop, "v1")]).toEqual([
		original,
		first,
	]);
	// the next version is written there too, never in a second folder
	expect(more.next.join()).not.toContain("worktree add");
	expect(
		(await typedIn(shop, work, "v1", { cases: "4" })).next.join(),
	).not.toContain("worktree add");
});

test("SH-1: the env file langgraph.json names is nowhere: the version runs, each line says so once, with the file and the folder looked in", async () => {
	const shop = await shopOnServers({ isEnvFileNamed: true });
	await shop.start();
	shop.worktree("a", "Monday");
	const lacking = `the versions run without .env, which langgraph.json names: it isn't in ${shop.folder}`;
	for (const cases of ["3", "4"]) {
		const { exit, said, text } = await typedIn(shop, shop.folder, "../a", {
			cases,
		});
		expect(exit).toBe(0);
		expect(`${said}\n${text}`.split(lacking)).toHaveLength(2);
	}
	expect(envServed(shop, "v1")).toBeUndefined();
	// in the checkout by the next line: served with it
	writeFileSync(join(shop.folder, ".env"), "GATEWAY=here\n");
	const { said } = await typedIn(shop, shop.folder, "v1", {
		cases: "4",
		replays: "4",
	});
	expect(said).not.toContain("run without");
	expect(envServed(shop, "v1")).toBe("GATEWAY=here\n");
});
