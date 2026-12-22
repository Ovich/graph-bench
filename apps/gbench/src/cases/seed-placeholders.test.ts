// T76: store.seed placeholders reach nested input and config, the hook's resolver and the bench's twin on the same cases;
// one that resolves to nothing is told by the dry run and record's pool line, the default seed taken.
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { seedNamespaceOf as hookResolver } from "../../capture/node/store-capture.mjs";
import { Calls } from "../calls";
import { folderWith, NOW } from "../calls/capture-fixture-files";
import { recordVerbWith } from "../recording";
import { Runs } from "../runs";
import { pooledCases } from ".";
import { seedNamespaceOf } from "./seed-placeholders";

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
	expect(said.text).toContain(`  intake: 3 kept`);
	expect(said.text).toContain(`\n    ${MISSED}`);
});

test("what the hook resolved is never counted missing, though the record dropped it; an older hook's line is recomputed", () => {
	const declared = ["documents", "{configurable.run_id}"];
	const { records } = poolWithSeedMisses(declared, [
		invoked(
			"e1",
			{},
			{
				seedResolved: [{ declared, namespace: ["documents", "run-1"] }],
			},
		),
		invoked("e2", {}),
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
