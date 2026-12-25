// The Node hook's store capture (store-capture §12 tests 1-3, 5-10, 17a, 17d, the hook's side of 18): the JS example's
// intake_js run in-process by its app script, under the hook, against the examples' stand-in.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { GraphDrawing } from "@graph-bench/langgraph";
import { seedTemplated } from "../src/records";
import {
	type IntakeAppRun,
	runIntakeApp,
	type StandIn,
	startStandIn,
} from "./capture-harness.ts";

const PER_RUN_TIMEOUT_MS = 120_000;
let standIn: StandIn;
beforeAll(async () => {
	standIn = await startStandIn();
});
afterAll(() => standIn.stop());

const linesOf = (run: IntakeAppRun, type: string) =>
	run.lines.filter((line) => line.type === type);
const snapshotOf = (run: IntakeAppRun, namespace: string[]) =>
	linesOf(run, "snapshot").find(
		(line) => JSON.stringify(line.namespace) === JSON.stringify(namespace),
	);
const itemKeysOf = (run: IntakeAppRun, hashes: unknown) =>
	(hashes as string[]).map(
		(hash) => linesOf(run, "item").find((line) => line.hash === hash)?.key,
	);
const storeLinesAt = (run: IntakeAppRun, namespace: string) =>
	linesOf(run, "store").filter(
		(line) => line.namespace?.toString() === namespace,
	);

/** A replay's seed: the user's cv documents, as many as asked, each a year newer, under `documents` taken whole; the
 * soft skills namespace left out. */
const seedWithCvs = (cvs: number) => ({
	case: "r1",
	namespaces: [
		["documents", "u1"],
		["profile", "u1"],
		["profile_writes", "u1"],
	],
	subtrees: [["documents"]],
	items: [
		...Array.from({ length: cvs }, (_, n) => ({
			namespace: ["documents", "u1"],
			key: `cv-${n}`,
			value: { owner: "u1", kind: "cv", text: `cv ${n}` },
			created_at: `${2020 + n}-01-01T00:00:00.000Z`,
			updated_at: `${2020 + n}-06-01T00:00:00.000Z`,
		})),
		{ namespace: ["profile", "u1"], key: "note", value: { text: "seeded" } },
	],
});

describe("the node hook's store capture", () => {
	test(
		"an in-process run: one entry per served graph, the nested one innermost, store calls with node and step, its model call linked",
		async () => {
			const run = await runIntakeApp(standIn.url, []);
			expect(run.output.error).toBeUndefined();
			expect(run.exitCode).toBe(0);
			const [intake, reading] = linesOf(run, "invoke");
			expect(intake).toMatchObject({
				graph: "intake_js",
				input: { userId: "u1" },
				configurable: {},
			});
			expect(intake?.root_run_id).toBe(intake?.entry);
			expect(reading).toMatchObject({
				graph: "profile_reading_js",
				parentEntry: intake?.entry,
				root_run_id: intake?.entry,
			});
			const stores = linesOf(run, "store");
			expect(
				stores.map((line) => [line.op, line.node, line.step, line.entry]),
			).toEqual([
				["search", "document_read", 1, intake?.entry],
				["get", "document_read", 1, intake?.entry],
				["get", "read_note", 1, reading?.entry],
				["put", "read_note", 1, reading?.entry],
				["put", "profile_written", 3, intake?.entry],
				["delete", "profile_written", 3, intake?.entry],
			]);
			// seq counts per root call, across the nested entry
			expect(stores.map((line) => line.seq)).toEqual([1, 2, 3, 4, 5, 6]);
			expect(stores[0]).toMatchObject({
				namespace: ["documents"],
				filter: { owner: "u1", kind: "cv" },
				limit: 5,
				result: [{ namespace: ["documents", "u1"], key: "doc-118" }],
			});
			expect(stores[1]).toMatchObject({ key: "list", result: null });
			// the model call goes to the innermost entry; its run stays the root's
			const [start] = linesOf(run, "start");
			expect(start).toMatchObject({
				entry: reading?.entry,
				root_run_id: intake?.entry,
			});
			expect(run.output.appStore).toEqual(["w-1", "w-2"]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T67b: the root's end is its last store line, written once, the nested entry saying none; its invoke says it will",
		async () => {
			const run = await runIntakeApp(standIn.url, []);
			const [intake, reading] = linesOf(run, "invoke");
			expect(intake?.endSaid).toBe(true);
			expect(reading?.endSaid).toBeUndefined();
			expect(linesOf(run, "root_ended")).toEqual([
				expect.objectContaining({
					entry: intake?.entry,
					root_run_id: intake?.entry,
				}),
			]);
			const ofEntries = run.lines.filter((line) =>
				["invoke", "store", "snapshot", "root_ended"].includes(line.type),
			);
			expect(ofEntries.at(-1)?.type).toBe("root_ended");
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T94 #1: an undeclared touch takes only what it read, before the call tree wrote there; a write takes nothing (H-1); items once",
		async () => {
			const run = await runIntakeApp(standIn.url, []);
			const snapshots = linesOf(run, "snapshot");
			expect(
				snapshots.map((line) => [
					String(line.namespace),
					itemKeysOf(run, line.items),
				]),
			).toEqual([
				// the search's limited, filtered answer: never the other user's documents, nor u1's letter
				["documents,u1", ["doc-118"]],
				// 17a: a get that found nothing takes its absence
				["soft_skills,u1", []],
				["profile,u1", ["note"]],
				// H-1: the nested entry's writes to profile_writes read nothing first: the hook never reads the app's store
			]);
			expect(snapshots.every((line) => line.partial === true)).toBe(true);
			expect(snapshots.some((line) => line.subtree)).toBe(false);
			expect(linesOf(run, "item")[0]).toMatchObject({
				created_at: expect.any(String),
				updated_at: expect.any(String),
			});
			const hashes = linesOf(run, "item").map((line) => line.hash);
			expect(new Set(hashes).size).toBe(hashes.length);
			expect(linesOf(run, "not_hermetic")).toEqual([]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T94 #1: a search over everyone's profiles takes the two it returned, two gets in one namespace both their items",
		async () => {
			const run = await runIntakeApp(standIn.url, ["scenario=reads"], {
				script: "scripts/store-safety-app.ts",
				hookSettings: { servedGraphs: ["safety_js"] },
			});
			expect(run.output.error).toBeUndefined();
			const taken = linesOf(run, "item").map((line) => String(line.namespace));
			expect(taken.filter((each) => each.startsWith("profiles,"))).toHaveLength(
				2,
			);
			expect(
				linesOf(run, "snapshot")
					.filter((line) => String(line.namespace) === "profile,u1")
					.flatMap((line) => itemKeysOf(run, line.items)),
			).toEqual(["note", "other"]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T94 #1: a declared prefix is walked whole up to 2,000 items; past that its lines are partial and the cut is said",
		async () => {
			const run = await runIntakeApp(
				standIn.url,
				["scenario=reads", "profiles=2001"],
				{
					script: "scripts/store-safety-app.ts",
					hookSettings: { servedGraphs: ["safety_js"], seed: [["profiles"]] },
				},
			);
			expect(run.output.error).toBeUndefined();
			expect(run.lines.find((line) => line.phase === "seed_cut")).toMatchObject(
				{
					namespace: ["profiles"],
					items: 2000,
					reason: 'seed of ["profiles"] cut at 2000 items',
				},
			);
			const under = linesOf(run, "snapshot").filter((line) =>
				String(line.namespace).startsWith("profiles"),
			);
			expect(under.every((line) => line.partial && !line.subtree)).toBe(true);
			expect(under.flatMap((line) => line.items as string[])).toHaveLength(
				2000,
			);
			const small = await runIntakeApp(standIn.url, ["scenario=reads"], {
				script: "scripts/store-safety-app.ts",
				hookSettings: { servedGraphs: ["safety_js"], seed: [["profiles"]] },
			});
			expect(snapshotOf(small, ["profiles"])).toMatchObject({ subtree: true });
			expect(snapshotOf(small, ["profiles"])?.partial).toBeUndefined();
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"a declaration replaces the default scope for its prefix, its {field} from the input; one resolving to nothing takes the default (T76)",
		async () => {
			const run = await runIntakeApp(standIn.url, [], {
				hookSettings: {
					servedGraphs: ["intake_js", "profile_reading_js"],
					seed: [
						["documents", "{userId}"],
						["profile", "{owner.person}"],
					],
				},
			});
			const taken = (first: string) =>
				linesOf(run, "snapshot")
					.map((line) => line.namespace as string[])
					.filter((namespace) => namespace[0] === first);
			expect(taken("documents")).toEqual([["documents", "u1"]]);
			expect(taken("profile")).toEqual([["profile", "u1"]]);
			expect(snapshotOf(run, ["profile", "u1"])?.subtree).toBeUndefined();
			// the root's invoke line carries each outcome, for the bench to count misses from
			expect(linesOf(run, "invoke")[0]?.seedResolved).toEqual([
				{ declared: ["documents", "{userId}"], namespace: ["documents", "u1"] },
				{ declared: ["profile", "{owner.person}"], missing: "owner.person" },
			]);
			expect(linesOf(run, "invoke")[1]?.seedResolved).toBeUndefined();
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"the name: metadata.graph_id set at the invoke, a nested invoke inheriting it named by its compiled name, an unserved one told",
		async () => {
			const byMetadata = await runIntakeApp(standIn.url, ["naming=metadata"]);
			expect(linesOf(byMetadata, "invoke").map((line) => line.graph)).toEqual([
				"intake_js",
				"profile_reading_js",
			]);
			const unnamed = await runIntakeApp(standIn.url, ["naming=unnamed"]);
			const unserved = unnamed.lines.find(
				(line) => line.phase === "unserved_graph",
			);
			expect(unserved).toMatchObject({ type: "status", graph: "LangGraph" });
			// T102: the app's frame that invoked it, where to name the graph
			expect(String(unserved?.at)).toMatch(/\.[cm]?[jt]s:\d+$/);
			expect(String(unserved?.at)).not.toContain("node_modules");
			// the served graph inside it is a root of its own
			const [reading] = linesOf(unnamed, "invoke");
			expect(reading).toMatchObject({ graph: "profile_reading_js" });
			expect(reading?.parentEntry).toBeUndefined();
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"ten invocations reading the same items store each item once",
		async () => {
			const tenTimes = await runIntakeApp(standIn.url, ["invocations=10"]);
			expect(linesOf(tenTimes, "invoke")).toHaveLength(20);
			const cv = linesOf(tenTimes, "item").filter(
				(line) => line.key === "doc-118",
			);
			expect(cv).toHaveLength(1);
			expect(
				linesOf(tenTimes, "snapshot").filter((line) =>
					(line.items as string[]).includes(String(cv[0]?.hash)),
				),
			).toHaveLength(10);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"four replays at once: each on its own seeded private store, the app's store untouched, misses marked",
		async () => {
			const replays = ["r-a", "r-b", "r-c", "r-d"];
			const run = await runIntakeApp(
				standIn.url,
				[`replays=${replays.join(",")}`],
				{
					seeds: Object.fromEntries(
						replays.map((replay, n) => [replay, seedWithCvs(n + 1)]),
					),
				},
			);
			expect(run.output.error).toBeUndefined();
			// each reads its own seed (n + 1 cvs)
			expect(run.output.notes?.map((notes) => notes[0])).toEqual([
				"1 cv, skills nothing",
				"2 cv, skills nothing",
				"3 cv, skills nothing",
				"4 cv, skills nothing",
			]);
			expect(run.output.appStore).toEqual(["w-0", "w-1"]);
			const roots = linesOf(run, "invoke").filter((line) => !line.parentEntry);
			expect(roots.map((line) => line.replay).sort()).toEqual(replays);
			// no snapshot of a replay: its seed is known
			expect(linesOf(run, "snapshot")).toEqual([]);
			// the get outside the seed (soft_skills) found nothing and is a miss; the search, in a subtree taken whole, is not
			const misses = storeLinesAt(run, "soft_skills,u1");
			expect(misses).toHaveLength(4);
			expect(
				misses.every((line) => line.result === null && line.miss === true),
			).toBe(true);
			expect(
				storeLinesAt(run, "documents").every((line) => line.miss === undefined),
			).toBe(true);
			// the private store's deletes went through it, and a replay's model calls are kept
			expect(
				linesOf(run, "store").filter((line) => line.op === "delete"),
			).toHaveLength(4);
			expect(linesOf(run, "start")).toHaveLength(4);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"the replay store: newest updated first, as Postgres orders a search; an absent get is no miss, an uncovered search is",
		async () => {
			const seed = {
				...seedWithCvs(3),
				subtrees: [],
				absent: [{ namespace: ["soft_skills", "u1"], key: "list" }],
			};
			const run = await runIntakeApp(standIn.url, ["replays=r-1"], {
				seeds: { "r-1": seed },
			});
			expect(run.output.error).toBeUndefined();
			const [search] = storeLinesAt(run, "documents");
			expect(
				(search?.result as { key: string }[] | undefined)?.map(
					(item) => item.key,
				),
			).toEqual(["cv-2", "cv-1", "cv-0"]);
			expect(search?.miss).toBe(true);
			expect(storeLinesAt(run, "soft_skills,u1")[0]?.miss).toBeUndefined();
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"another writer under the run: a read that differs from what was taken and written flags the entry not hermetic",
		async () => {
			const run = await runIntakeApp(standIn.url, ["meddle=1"]);
			expect(run.output.error).toBeUndefined();
			const [, reading] = linesOf(run, "invoke");
			expect(linesOf(run, "not_hermetic")).toEqual([
				expect.objectContaining({
					entry: reading?.entry,
					node: "read_note",
					op: "get",
					namespace: ["profile", "u1"],
					key: "note",
				}),
			]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"a version's server, no replay: nothing written",
		async () => {
			const run = await runIntakeApp(standIn.url, [], {
				isVersionServer: true,
			});
			expect(run.exitCode).toBe(0);
			expect(run.lines).toEqual([]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"reads outside the store: an HTTP request and a connection a node opens, never the model call's",
		async () => {
			const port = new URL(standIn.url).port;
			const run = await runIntakeApp(standIn.url, [
				`lookup=${standIn.url}/health?user=u1`,
				`database=127.0.0.1:${port}`,
			]);
			const [intake] = linesOf(run, "invoke");
			expect(
				linesOf(run, "outside_read").map((line) => [
					line.kind,
					line.host,
					line.path,
					line.node,
					line.entry,
				]),
			).toEqual([
				[
					"http",
					`127.0.0.1:${port}`,
					"/health",
					"document_read",
					intake?.entry,
				],
				["tcp", `127.0.0.1:${port}`, undefined, "document_read", intake?.entry],
			]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T82, an offer's shape: a seed taken under thread T1, its thread by its placeholder, read by a replay under T2",
		async () => {
			const taken = await runIntakeApp(standIn.url, ["thread=T1"]);
			const items = linesOf(taken, "item").map(({ namespace, key, value }) => ({
				namespace,
				key,
				value,
			})) as { namespace: string[]; key: string; value: unknown }[];
			const seed = {
				case: "offer",
				namespaces: linesOf(taken, "snapshot").map(
					(line) => line.namespace as string[],
				),
				items,
			};
			const templated = seedTemplated(seed, { thread_id: "T1" });
			expect(templated.namespaces).toContainEqual([
				"profile",
				"thread",
				"{configurable.thread_id}",
			]);
			const run = await runIntakeApp(
				standIn.url,
				["thread=T2", "replays=r-templated,r-literal"],
				{ seeds: { "r-templated": templated, "r-literal": seed } },
			);
			expect(run.output.notes?.map((notes) => notes[0])).toEqual([
				"1 cv, skills nothing, offer found",
				"1 cv, skills nothing, offer nothing",
			]);
			const [templatedRead, literalRead] = ["r-templated", "r-literal"].map(
				(replay) => {
					const root = linesOf(run, "invoke").find(
						(line) => line.replay === replay && !line.parentEntry,
					);
					return storeLinesAt(run, "profile,thread,T2").find(
						(line) => line.entry === root?.entry,
					);
				},
			);
			expect(templatedRead?.miss).toBeUndefined();
			expect(literalRead).toMatchObject({
				miss: true,
				keyedBy: "configurable.thread_id",
			});
		},
		PER_RUN_TIMEOUT_MS,
	);

	const safetyApp = (
		args: string[],
		options: Parameters<typeof runIntakeApp>[2] = {},
	) =>
		runIntakeApp(standIn.url, args, {
			script: "scripts/store-safety-app.ts",
			hookSettings: { servedGraphs: ["safety_js"] },
			...options,
		});

	test(
		"T94 #3: a recorded configurable keeps the app's ids, never the server's auth user nor forwarded headers",
		async () => {
			const run = await safetyApp(["scenario=reads", "thread=T1"]);
			expect(run.output.error).toBeUndefined();
			expect(linesOf(run, "invoke")[0]?.configurable).toEqual({
				user_id: "u1",
			});
			expect(JSON.stringify(run.lines)).not.toContain("secret");
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T94 #4: a replay with no readable hook.json, or of a graph hook.json does not serve, fails and never runs on the app's store",
		async () => {
			for (const hookSettings of [null, { servedGraphs: ["other_js"] }]) {
				const run = await runIntakeApp(standIn.url, ["replays=r-1"], {
					hookSettings,
				});
				expect(run.exitCode).not.toBe(0);
				expect(run.output.error).toContain("gbench: replay r-1 refused");
				expect(linesOf(run, "store")).toEqual([]);
			}
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T94: ops issued together reach the store in the app's order, the hook reading nothing before a write (H-1)",
		async () => {
			const run = await safetyApp(["scenario=order"]);
			expect(run.output.error).toBeUndefined();
			expect(run.output.received).toEqual(["put k", "delete x", "put k"]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T94 (review #1): a resend under the same replay id starts from the seed, never from the crashed attempt's write",
		async () => {
			const run = await safetyApp(["scenario=resend", "replay=r-x"], {
				seeds: {
					"r-x": {
						case: "c",
						namespaces: [["counter"]],
						items: [{ namespace: ["counter"], key: "n", value: { value: 0 } }],
					},
				},
			});
			expect(run.output.notes).toEqual([["crashed"], ["read 0"]]);
			expect(run.output.received).toEqual([]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T94 (review #2): a limited search on the replay store sorts the whole match before it pages, a put item first",
		async () => {
			const run = await safetyApp(["scenario=sorted", "replay=r-s"], {
				seeds: {
					"r-s": {
						case: "c",
						namespaces: [["docs"]],
						subtrees: [["docs"]],
						items: Array.from({ length: 6 }, (_, n) => ({
							namespace: ["docs"],
							key: `d${n}`,
							value: { n },
							updated_at: `${2020 + n}-01-01T00:00:00.000Z`,
						})),
					},
				},
			});
			expect(run.output.notes).toEqual([["new,d5,d4,d3,d2"]]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T94 (review #4): a seed's key named by its thread placeholder is the replay's own thread; a literal one a miss keyed by it",
		async () => {
			const seedKeyed = (key: string) => ({
				case: "c",
				namespaces: [],
				items: [{ namespace: ["conversations"], key, value: { turns: 2 } }],
			});
			for (const [key, note, miss] of [
				["{configurable.thread_id}", "conversation found", undefined],
				["T1", "conversation nothing", true],
			] as const) {
				const run = await safetyApp(
					["scenario=conversation", "thread=T2", "replay=r-c"],
					{ seeds: { "r-c": seedKeyed(key) } },
				);
				expect(run.output.notes).toEqual([[note]]);
				const [read] = storeLinesAt(run, "conversations");
				expect(read?.miss).toBe(miss);
				if (miss) expect(read?.keyedBy).toBe("configurable.thread_id");
			}
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T94 #1 on replay: an item the seed holds is read, another key of its namespace is a miss, an undeclared search a miss",
		async () => {
			const run = await safetyApp(["scenario=reads", "replay=r-p"], {
				seeds: {
					"r-p": {
						case: "c",
						namespaces: [],
						items: [
							{
								namespace: ["profile", "u1"],
								key: "note",
								value: { text: "x" },
							},
						],
					},
				},
			});
			expect(run.output.error).toBeUndefined();
			const misses = linesOf(run, "store").map((line) => [
				line.op,
				line.key ?? String(line.namespace),
				line.miss,
			]);
			expect(misses).toEqual([
				["search", "profiles", true],
				["get", "note", undefined],
				["get", "other", true],
				["search", "profile,u1", true],
			]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T94 (review #7): a declared namespace a get walked first is marked taken with everything under it, its later search covered",
		async () => {
			const run = await safetyApp(["scenario=reads"], {
				hookSettings: {
					servedGraphs: ["safety_js"],
					seed: [["profile", "{configurable.user_id}"]],
				},
			});
			expect(snapshotOf(run, ["profile", "u1"])).toMatchObject({
				subtree: true,
			});
			expect(
				linesOf(run, "snapshot").filter(
					(line) => String(line.namespace) === "profile,u1",
				),
			).toHaveLength(1);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T101: an app store with get and put only, a nested graph reading too: seeds from what the calls returned, the declared prefix it can't list said once, no hook error",
		async () => {
			const run = await safetyApp(["scenario=nosearch"], {
				hookSettings: {
					servedGraphs: ["safety_js", "inner_js"],
					seed: [["documents", "person", "{configurable.user_id}"]],
				},
			});
			expect(run.output.error).toBeUndefined();
			expect(run.output.notes).toEqual([["cv found", "note found"]]);
			expect(run.lines.filter((line) => line.phase === "hook_error")).toEqual(
				[],
			);
			expect(
				run.lines.filter((line) => line.phase === "seed_unlistable"),
			).toEqual([
				expect.objectContaining({
					namespace: ["documents", "person", "u1"],
					reason: `store.seed ["documents","person","{configurable.user_id}"]: this store can't list, so only touched keys are seeded`,
					error: expect.stringContaining("the store serves no search"),
				}),
			]);
			const [outer, nested] = linesOf(run, "invoke");
			expect(nested?.parentEntry).toBe(outer?.entry);
			expect(
				linesOf(run, "snapshot").map((line) => [
					String(line.namespace),
					itemKeysOf(run, line.items),
					line.entry === nested?.entry,
					line.partial,
				]),
			).toEqual([
				["documents,person,u1", ["cv"], false, true],
				["profile,u1", ["note"], true, true],
			]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"H-1: a write-only namespace: the hook never reads the app's store, no hook error, each write's unread before said once",
		async () => {
			const run = await safetyApp(["scenario=writeonly"]);
			expect(run.output.error).toBeUndefined();
			expect(run.lines.filter((line) => line.phase === "hook_error")).toEqual(
				[],
			);
			expect(run.output.received).toEqual(["put w-1", "put w-1", "delete w-2"]);
			expect(
				linesOf(run, "store").map((line) => [
					line.op,
					line.key,
					line.beforeNotRead,
				]),
			).toEqual([
				["put", "w-1", true],
				["put", "w-1", undefined],
				["delete", "w-2", true],
			]);
			expect(linesOf(run, "snapshot")).toEqual([]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T111 R2: hook.json's dataVersion is stamped on a version's server only; elsewhere the checkout's own, here none",
		async () => {
			const stamped = async (isVersionServer: boolean) =>
				linesOf(
					await runIntakeApp(
						standIn.url,
						isVersionServer ? ["replays=r-1"] : [],
						{
							seeds: isVersionServer ? { "r-1": seedWithCvs(1) } : {},
							hookSettings: {
								servedGraphs: ["intake_js", "profile_reading_js"],
								dataVersion: "3",
							},
						},
					),
					"invoke",
				)[0]?.dataVersion;
			expect(await stamped(true)).toBe("3");
			// examples/js-graph has no gbench.json: none stamped, the bench reads the checkout's
			expect(await stamped(false)).toBeUndefined();
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T124 (c1v1-7): a declared scope whose placeholder is in its namespace resolves to the run's thread and is walked whole",
		async () => {
			const run = await runIntakeApp(standIn.url, ["thread=T1"], {
				hookSettings: {
					servedGraphs: ["intake_js", "profile_reading_js"],
					seed: [["profile", "thread", "{configurable.thread_id}"]],
				},
			});
			expect(run.output.error).toBeUndefined();
			expect(linesOf(run, "invoke")[0]?.seedResolved).toEqual([
				{
					declared: ["profile", "thread", "{configurable.thread_id}"],
					namespace: ["profile", "thread", "T1"],
				},
			]);
			expect(snapshotOf(run, ["profile", "thread", "T1"])).toMatchObject({
				subtree: true,
			});
		},
		PER_RUN_TIMEOUT_MS,
	);

	const outputsOf = (run: IntakeAppRun) => linesOf(run, "invoke_output");
	const servedSafety = { servedGraphs: ["safety_js", "inner_js"] };
	// an app: no GBENCH_STORE_SEEDS, never a version server
	const app = { isVersionServer: false };

	test(
		"T134: each kept app entry's output once its invoke completes, root and nested, with the root's seq; a replay's none",
		async () => {
			const run = await runIntakeApp(standIn.url, [], app);
			const [intake, reading] = linesOf(run, "invoke");
			const outputs = outputsOf(run);
			expect(outputs.map((line) => line.entry)).toEqual([
				reading?.entry,
				intake?.entry,
			]);
			expect(outputs[0]).toMatchObject({
				root_run_id: intake?.entry,
				seq: 4,
				output: { userId: "u1", notes: ["profile read"] },
			});
			expect(outputs[1]?.output).toMatchObject({
				notes: ["1 cv, skills nothing", "profile read", "profile written"],
			});
			const replayed = await runIntakeApp(standIn.url, ["replays=r-1"], {
				seeds: { "r-1": seedWithCvs(1) },
			});
			expect(outputsOf(replayed)).toEqual([]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"each graph's definition is written once per process, as LangGraph draws it, with its subgraphs' insides and without; a server's own graphs are not",
		async () => {
			const run = await runIntakeApp(standIn.url, [], app);
			const drawn = linesOf(run, "graph_structure") as unknown as {
				graph: string;
				xray: GraphDrawing;
				flat: GraphDrawing;
			}[];
			expect(drawn.map((line) => line.graph).sort()).toEqual([
				"intake_js",
				"profile_reading_js",
			]);
			for (const { xray, flat } of drawn) {
				const ids = flat.nodes.map(({ id }) => id);
				expect(ids).toContain("__start__");
				expect(ids.length).toBeGreaterThan(2);
				expect(xray.edges.length).toBeGreaterThanOrEqual(flat.edges.length);
			}
			const served = await safetyApp(["scenario=nested", "serverRun=srv-1"], {
				hookSettings: servedSafety,
				...app,
			});
			expect(
				linesOf(served, "graph_structure").map((line) => line.graph),
			).toEqual(["inner_js"]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T134: a server run's root keeps no output line (its thread holds it); the graph nested in it does",
		async () => {
			const run = await safetyApp(["scenario=nested", "serverRun=srv-1"], {
				hookSettings: servedSafety,
				...app,
			});
			expect(run.output.error).toBeUndefined();
			const [root, nested] = linesOf(run, "invoke");
			expect(outputsOf(run).map((line) => line.entry)).toEqual([nested?.entry]);
			expect(root?.run_id).toBe("srv-1");
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T134: no output line for an invocation that did not complete: interrupted, or thrown",
		async () => {
			const interrupted = await safetyApp(["scenario=interrupt", "thread=T1"], {
				hookSettings: servedSafety,
				...app,
			});
			expect(interrupted.output.error).toBeUndefined();
			expect(linesOf(interrupted, "invoke")).toHaveLength(1);
			expect(outputsOf(interrupted)).toEqual([]);
			// a first invocation that throws after its write, then one that completes: its output alone
			const thrown = await safetyApp(["scenario=resend"], {
				hookSettings: servedSafety,
				...app,
			});
			// the crash wrote 8 to the app's own store first
			expect(thrown.output.notes).toEqual([["crashed"], ["read 8"]]);
			const [crashed, completed] = linesOf(thrown, "invoke");
			expect(crashed?.entry).not.toBe(completed?.entry);
			expect(outputsOf(thrown).map((line) => line.entry)).toEqual([
				completed?.entry,
			]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T134: a streamed run's output is what it ended with, whatever the stream gives and however little of it is read",
		async () => {
			for (const stream of ["updates", "messages,custom", "none", "left"]) {
				const run = await safetyApp(["scenario=nested", `stream=${stream}`], {
					hookSettings: servedSafety,
					...app,
				});
				expect(run.output.error).toBeUndefined();
				expect([stream, outputsOf(run).map((line) => line.output)]).toEqual([
					stream,
					[{ notes: ["note found"] }, { notes: ["note found"] }],
				]);
			}
			const interrupted = await safetyApp(
				["scenario=interrupt", "thread=T1", "stream=updates"],
				{ hookSettings: servedSafety, ...app },
			);
			expect(interrupted.output.notes).toHaveLength(1);
			expect(outputsOf(interrupted)).toEqual([]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T134: before LangGraph 0.2.39, with no loop to see, a plain invoke's output is still kept, another stream's is not",
		async () => {
			const outputOf = async (...args: string[]) =>
				outputsOf(
					await safetyApp(["loop=hidden", ...args], {
						hookSettings: servedSafety,
						...app,
					}),
				).map((line) => line.output);
			const note = { notes: ["note found"] };
			expect(await outputOf("scenario=nested")).toEqual([note, note]);
			// its nested graph is invoked: that one's is
			expect(await outputOf("scenario=nested", "stream=updates")).toEqual([
				note,
			]);
			expect(await outputOf("scenario=interrupt", "thread=T1")).toEqual([]);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T134: an output's secrets are redacted as an input's; past 1 MB it is cut, its size said",
		async () => {
			const secret = await safetyApp(["scenario=secret"], {
				hookSettings: servedSafety,
				...app,
			});
			const [said] = outputsOf(secret);
			// its place stays, so that a case can say it is not whole
			expect(said?.output).toEqual({ notes: ["kept"], apiKey: "<redacted>" });
			expect(said?.secretShaped).toEqual(["output.apiKey"]);
			expect(JSON.stringify(secret.lines)).not.toContain("not-a-real-key");
			const large = await safetyApp(["scenario=large"], {
				hookSettings: servedSafety,
				...app,
			});
			const [cut] = outputsOf(large);
			expect(cut?.output).toBeUndefined();
			expect(cut?.outputCut).toBeGreaterThan(1_000_000);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"under tsx as under plain Node",
		async () => {
			const run = await runIntakeApp(standIn.url, [], { runner: "tsx" });
			expect(run.output.error).toBeUndefined();
			expect(linesOf(run, "invoke").map((line) => line.graph)).toEqual([
				"intake_js",
				"profile_reading_js",
			]);
			expect(linesOf(run, "store")).toHaveLength(6);
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"T97 #3: a nested invoke line carries the root's seq at its start, a root's none",
		async () => {
			const run = await runIntakeApp(standIn.url, []);
			const [intake, reading] = linesOf(run, "invoke");
			expect(intake?.seq).toBeUndefined();
			// the root's search and get came before it
			expect(reading?.seq).toBe(2);
		},
		PER_RUN_TIMEOUT_MS,
	);
});
