// The Node hook's store capture (store-capture §12 tests 1-3, 5-10, 17a, 17d, the hook's side of 18): the JS example's
// intake_js run in-process by its app script, under the hook, against the examples' stand-in.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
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
		"snapshots: taken once per root call before its writes, a search's subtree, an empty namespace whole, items once",
		async () => {
			const run = await runIntakeApp(standIn.url, []);
			const snapshots = linesOf(run, "snapshot").map((line) => line.namespace);
			expect(snapshots).toEqual([
				["documents"],
				["documents", "u1"],
				["documents", "u2"],
				["soft_skills", "u1"],
				["profile", "u1"],
				["profile_writes", "u1"],
			]);
			// 17a: a get where nothing is held seeds the namespace empty
			expect(snapshotOf(run, ["soft_skills", "u1"])?.items).toEqual([]);
			// the search's prefix is taken whole, and said so; an item keeps its own times
			expect(snapshotOf(run, ["documents"])?.subtree).toBe(true);
			expect(snapshotOf(run, ["documents", "u1"])?.subtree).toBeUndefined();
			expect(linesOf(run, "item")[0]).toMatchObject({
				created_at: expect.any(String),
				updated_at: expect.any(String),
			});
			// first touched by the nested entry's write of w-1, which exists: taken before it, so the write reads "edit"
			const writes = snapshotOf(run, ["profile_writes", "u1"]);
			expect(itemKeysOf(run, writes?.items)).toEqual(["w-0", "w-1"]);
			const [, reading] = linesOf(run, "invoke");
			expect(writes?.entry).toBe(reading?.entry);
			const hashes = linesOf(run, "item").map((line) => line.hash);
			expect(new Set(hashes).size).toBe(hashes.length);
			expect(linesOf(run, "not_hermetic")).toEqual([]);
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
					dataVersion: "3",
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
			expect(linesOf(run, "invoke")[0]?.dataVersion).toBe("3");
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
			expect(
				unnamed.lines.find((line) => line.phase === "unserved_graph"),
			).toMatchObject({ type: "status", graph: "LangGraph" });
			// the served graph inside it is a root of its own
			const [reading] = linesOf(unnamed, "invoke");
			expect(reading).toMatchObject({ graph: "profile_reading_js" });
			expect(reading?.parentEntry).toBeUndefined();
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"ten invocations reading the same items store each item once; over 2,000 items a namespace is large, nothing cut",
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
			const large = await runIntakeApp(standIn.url, ["documents=2001"]);
			const shared = snapshotOf(large, ["documents", "u2"]);
			expect(shared?.large).toBe(2002);
			expect(shared?.items).toHaveLength(2002);
			expect(snapshotOf(large, ["documents", "u1"])?.large).toBeUndefined();
		},
		PER_RUN_TIMEOUT_MS,
	);

	test(
		"four replays at once, recording off: each on its own seeded private store, the app's store untouched, misses marked",
		async () => {
			const replays = ["r-a", "r-b", "r-c", "r-d"];
			const run = await runIntakeApp(
				standIn.url,
				[`replays=${replays.join(",")}`],
				{
					recording: false,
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
			// the private store's deletes went through it, and a replay's model calls are kept, recording off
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
		"recording off and no replay: nothing written",
		async () => {
			const run = await runIntakeApp(standIn.url, [], { recording: false });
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
