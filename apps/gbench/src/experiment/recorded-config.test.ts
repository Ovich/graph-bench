// What a run was recorded with, from the recording to the replay: a case replayed without its run's config answers as the
// graph does with none, and nothing would say so.
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { useScratchBenchHome } from "../lib/bench-home.fixture";
import { Versions } from "../versions";
import {
	CONFIG,
	FILE,
	recordConversations,
	type Shop,
	shopWith,
} from "./shop.fixture";

setDefaultTimeout(60_000);
// the bench's own replay sender makes a version hook: its files in a home of this file's own
useScratchBenchHome();

const opened: Shop[] = [];
// T129: each stop waits on its own bounds (its server's PID tree, its port free); under load that is past the hook's
// default 5 s, and a stop cut short would run on into the next file, its servers stopped as not this file's
afterAll(async () => {
	for (const { context } of opened)
		await Versions.stop(Versions.at(context), "all").catch(() => {});
}, 60_000);

const THREADS = FILE.replace(
	"{ from: recording:1 }",
	`{ from: [${[1, 2, 3, 4, 5, 6].map((n) => `thread:thread-${n}`).join(", ")}] }`,
);
const REQUIRES = { shop: { requires: ["configurable.shop"] } };

test("recorded by thread, replayed on a real server: each replay is sent the config its run had, and answers by it", async () => {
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
			replay: REQUIRES,
		}),
	);
	shop.write(THREADS);
	// the bench's own way to the server, not the shop's stand-in; its answers are all the same, so nobody judges
	delete shop.ways.sender;
	expect((await shop.start()).exit).toBe(0);
	const tried = await shop.tryIt(shop.worktree("a", "Monday"));
	expect(tried.exit).toBe(0);
	expect(shop.records.cases.get("r1")?.configurable).toEqual(CONFIG);
	const held = shop.records.experiments.held(1);
	expect(held).toHaveLength(36);
	for (const { sampleId } of held)
		expect(shop.records.samples.get(sampleId)?.nodes).toMatchObject([
			{ node: "write", output: { reply: "it comes Monday, says The shop" } },
			{ node: "send", output: { sent: "it comes Monday, says The shop" } },
		]);
});

test("recorded without what its graph needs: refused by its path, and nothing said of cases nobody could read", async () => {
	const shop = shopWith({ conversations: 0 });
	recordConversations(shop.records, 6, { config: null });
	writeFileSync(join(shop.folder, "held.json"), '{ "r1": ["Monday"] }');
	shop.write(THREADS.concat("  references: held.json\n  disputed: [r1]\n"));
	expect((await shop.start()).exit).toBe(0);
	const { exit, text } = await shop.tryIt(shop.worktree("a", "Monday"));
	expect(exit).toBe(2);
	expect(text).toBe(
		"no case of shop/write yet; 6 cases cannot be replayed, r6: recorded without configurable.shop, which shop needs",
	);
	// a graph that asks for none: a run truly recorded without is a case like any
	writeFileSync(join(shop.folder, "gbench.json"), "{}");
	expect((await shop.start()).exit).toBe(0);
});

test("a run as a list reads it says its config was not read", () => {
	const { records } = shopWith({ conversations: 1 });
	expect(records.runs.heads({ limit: 1 })[0]?.config).toBe("not read");
	expect(records.runs.get({ graphId: "shop", name: "r1" })?.config).toEqual(
		CONFIG,
	);
});
