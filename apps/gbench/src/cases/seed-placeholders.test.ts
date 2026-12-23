// T76: store.seed placeholders reach nested input and config, the hook's resolver and the bench's twin on the same cases;
// one that resolves to nothing is told by the dry run and record's pool line, the default seed taken.
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { seedNamespaceOf as hookResolver } from "../../capture/node/store-capture.mjs";
import { Calls } from "../calls";
import { folderWith, NOW } from "../calls/capture-fixture-files";
import { caseStoreView, storeViewLines, storeViewOf } from "../compare";
import { recordVerbWith } from "../recording";
import { type CaseRecord, seedTemplated } from "../records";
import { Runs } from "../runs";
import { pooledCases } from ".";
import { seedNamespaceOf, seedResolved } from "./seed-placeholders";

const invocation = {
	input: { userId: "u1", owner: { person: "p7" }, items: [{ id: 42 }] },
	configurable: { tenant: "acme" },
};
const cases: [string[], ReturnType<typeof seedNamespaceOf>][] = [
	[["documents", "{userId}"], { namespace: ["documents", "u1"] }],
	[["people", "{owner.person}"], { namespace: ["people", "p7"] }],
	[["items", "{items.0.id}"], { namespace: ["items", "42"] }],
	[
		["t", "{configurable.tenant}", "x-{userId}"],
		{ namespace: ["t", "acme", "x-u1"] },
	],
	[["people", "{owner.team}"], { missing: "owner.team" }],
	[["people", "{owner}"], { missing: "owner" }],
	[["t", "{configurable.region}"], { missing: "configurable.region" }],
	[["plain"], { namespace: ["plain"] }],
];

test.each(cases)(
	"%j resolves alike in the hook and the bench",
	(declared, resolved) => {
		expect(seedNamespaceOf(declared, invocation)).toEqual(resolved);
		expect(hookResolver(declared, invocation)).toEqual(resolved);
	},
);

const line = (fields: object) =>
	JSON.stringify({ t: NOW - 1000, pid: 5, ...fields });
const invoked = (entry: string, input: object, fields: object = {}) => [
	line({
		type: "invoke",
		entry,
		root_run_id: entry,
		graph: "intake",
		input,
		configurable: {},
		...fields,
	}),
	line({ type: "snapshot", entry, namespace: ["documents", entry], items: [] }),
];

/** A pool of intake from these invoke lines, all touching `documents`, gbench.json declaring one seed scope there. */
function poolWithSeedMisses(
	declared = ["documents", "{owner.person}"],
	invocations = [
		invoked("e1", { owner: { person: "p1" } }),
		invoked("e2", { owner: {} }),
		invoked("e3", {}),
	],
) {
	const made = folderWith();
	writeFileSync(
		join(made.folder, "gbench.json"),
		JSON.stringify({ store: { seed: [declared] } }),
	);
	writeFileSync(
		join(made.folder, "langgraph.json"),
		JSON.stringify({ graphs: { intake: "./a.ts:graph" } }),
	);
	made.records.recordings.start();
	writeFileSync(made.file(5), `${invocations.flat().join("\n")}\n`);
	Calls.captured.readNow(made.records, {
		...made.intake,
		keptCall: (call: Parameters<typeof Runs.keepAppRun>[2]) =>
			Runs.keepAppRun(made.records, made.folder, call, false),
		rootsClosed: (closings: Parameters<typeof Runs.closeEntryRuns>[1]) =>
			Runs.closeEntryRuns(made.records, closings),
		keptEntry: (invoke: Parameters<typeof Runs.keepEntry>[2]) =>
			Runs.keepEntry(made.records, made.folder, invoke),
	});
	return made;
}

const MISSED =
	'store.seed ["documents","{owner.person}"]: owner.person missing in 2 of 3 runs (default seed taken)';

test("the dry run tells a placeholder that resolved to nothing, the default seed taken", () => {
	const { records } = poolWithSeedMisses();
	const found = pooledCases(
		records,
		"intake",
		{ from: "intake" },
		{ versionName: "the original", isKept: false },
	);
	expect(found.cases).toHaveLength(3);
	expect(found.told).toContain(MISSED);
});

test("record's pool line tells it under its graph", async () => {
	const { records, folder } = poolWithSeedMisses();
	const said = await recordVerbWith(Runs.cutRecording)(
		{ folder, clock: () => new Date(NOW), authHeader: undefined, records },
		{ verb: "record", args: [], flags: {}, folder: "" },
	);
	expect(said.text).toContain(`  intake: 3 recorded`);
	expect(said.text).toContain(`\n    ${MISSED}`);
});

test("what the hook resolved is never counted missing, though the record dropped it; an older hook's line is recomputed", () => {
	const declared = ["documents", "{configurable.run_id}"];
	const { records } = poolWithSeedMisses(declared, [
		invoked(
			"e1",
			{ n: 1 },
			{
				seedResolved: [{ declared, namespace: ["documents", "run-1"] }],
			},
		),
		invoked("e2", { n: 2 }),
	]);
	const found = pooledCases(
		records,
		"intake",
		{ from: "intake" },
		{ versionName: "the original", isKept: false },
	);
	expect(found.told).toContain(
		'store.seed ["documents","{configurable.run_id}"]: configurable.run_id missing in 1 of 2 runs (default seed taken)',
	);
});

test("T82: an offer's seed, taken under its thread, names it by its placeholder; told by the dry run, read as a replay's own thread", () => {
	const offer = ["profile", "thread", "T1"];
	const { records } = poolWithSeedMisses(
		["documents", "{owner.person}"],
		[
			[
				line({
					type: "invoke",
					entry: "e1",
					root_run_id: "e1",
					thread: "T1",
					graph: "intake",
					input: {},
					configurable: {},
				}),
				line({
					type: "item",
					hash: "h1",
					namespace: offer,
					key: "offer",
					value: 1,
				}),
				line({
					type: "snapshot",
					entry: "e1",
					namespace: offer,
					items: ["h1"],
				}),
			],
		],
	);
	const found = pooledCases(
		records,
		"intake",
		{ from: "intake" },
		{ versionName: "the original", isKept: false },
	);
	const templated = ["profile", "thread", "{configurable.thread_id}"];
	expect(found.cases[0]?.seed).toMatchObject({
		namespaces: [templated],
		items: [{ namespace: templated, key: "offer" }],
	});
	expect(found.told).toContain(
		'store namespace ["profile","thread","{configurable.thread_id}"] is keyed by the run\'s own id: seeded through its placeholder, each replay reading its own (r1)',
	);
	const replayed = caseStoreView(
		found.cases[0] as CaseRecord,
		[
			{
				type: "store",
				t: 0,
				pid: 0,
				entry: "r",
				node: "n",
				step: 1,
				seq: 1,
				op: "put",
				namespace: ["profile", "thread", "T2"],
				key: "offer",
				value: 2,
			},
		],
		{ thread_id: "T2" },
	);
	expect(replayed?.changes).toEqual([
		expect.objectContaining({ change: "edit", before: 1, after: 2 }),
	]);
});

test("T97: the store view fills the seed's {configurable.run_id} with the run's own id, as the hook does", () => {
	const templated = ["scratch", "{configurable.run_id}"];
	const replayed = caseStoreView(
		{
			name: "r1",
			seed: {
				namespaces: [templated],
				items: [{ namespace: templated, key: "draft", value: 1 }],
			},
		},
		[
			{
				type: "store",
				t: 0,
				pid: 0,
				entry: "r",
				node: "n",
				step: 1,
				seq: 1,
				op: "put",
				namespace: ["scratch", "R2"],
				key: "draft",
				value: 2,
			},
		],
		{ thread_id: "T2", run_id: "R2" },
	);
	expect(replayed?.changes).toEqual([
		expect.objectContaining({ change: "edit", before: 1, after: 2 }),
	]);
});

test("T82: a miss keyed by the run's own thread names its placeholder, not a wider seed", () => {
	const lines = storeViewLines(
		storeViewOf({ namespaces: [], items: [] }, [
			{
				type: "store",
				t: 0,
				pid: 0,
				entry: "r",
				node: "offer_read",
				step: 1,
				seq: 1,
				op: "get",
				namespace: ["profile", "thread", "T2"],
				key: "offer",
				result: null,
				miss: true,
				keyedBy: "configurable.thread_id",
			},
		]),
	);
	expect(lines).toContain(
		'  offer_read@1 get ["profile","thread","T2"] "offer": outside the seed; keyed by this run\'s own configurable.thread_id, which the seed names "{configurable.thread_id}" (a kept run\'s seed does)',
	);
});

test("T94 #1: an undeclared search's miss says a version may need items the original never read", () => {
	const lines = storeViewLines(
		storeViewOf({ namespaces: [], items: [] }, [
			{
				type: "store",
				t: 0,
				pid: 0,
				entry: "r",
				node: "search_profiles",
				step: 1,
				seq: 1,
				op: "search",
				namespace: ["profiles"],
				limit: 2,
				result: [],
				miss: true,
			},
		]),
	);
	expect(lines).toContain(
		`  search_profiles@1 search ["profiles"]: outside the seed; a version's search on ["profiles"] may need items the original never read: declare it under store.seed, gbench.json { "store": { "seed": [[…]] } }`,
	);
});

test("T94 (review #4): a seed's item key and absent read that are the run's thread are named by its placeholder, filled again for a replay", () => {
	const templated = seedTemplated(
		{
			namespaces: [],
			absent: [{ namespace: ["drafts"], key: "T1" }],
			items: [{ namespace: ["conversations"], key: "T1", value: { turns: 2 } }],
		},
		{ thread_id: "T1" },
	);
	expect(templated.items[0]?.key).toBe("{configurable.thread_id}");
	expect(templated.absent?.[0]?.key).toBe("{configurable.thread_id}");
	const resolved = seedResolved(templated, {
		input: {},
		configurable: { thread_id: "T2" },
	});
	expect(resolved.items[0]?.key).toBe("T2");
	expect(resolved.absent?.[0]?.key).toBe("T2");
});
