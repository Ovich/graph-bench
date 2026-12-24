// A whole graph's case replayed on a version server the bench starts, the store hook always loaded (store-capture §5;
// spec tests 4, 8, 13, 17b, 17c): `intake_js` run in-process by the example's app, its entry kept; then replayed 4 at
// once on the version's server, each on a private store seeded from its own seed file. Output and store changes equal
// the app's; each replay sees its own seed and no other's writes; the server's own store is untouched; the replay's start
// time is the case's; its lines are kept with recording off. The JS example on the stand-in, $0.
import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runIntakeApp } from "../../apps/gbench/capture/capture-harness";
import { Calls } from "../../apps/gbench/src/calls";
import { storeViewOf } from "../../apps/gbench/src/compare";
import { replaySender } from "../../apps/gbench/src/experiment/replays";
import { git } from "../../apps/gbench/src/lib/git-fixture";
import { type CaseRecord, Records } from "../../apps/gbench/src/records";
import { Versions } from "../../apps/gbench/src/versions";
import { servedExamples, skipReasonOf } from "../calls-flow/gbench-session";

const repository = resolve(import.meta.dir, "../..");
const skipped = skipReasonOf(servedExamples[0]);
const scratch = mkdtempSync(join(tmpdir(), "gb-"));
const home = process.env.GBENCH_HOME;

afterAll(() => {
	if (home === undefined) delete process.env.GBENCH_HOME;
	else process.env.GBENCH_HOME = home;
});

test.skipIf(skipped !== undefined)(
	skipped
		? `js: skipped, ${skipped}`
		: "js: a whole graph's case replays 4 at once on its version's hooked server, each on its own seed, as the app ran it",
	async () => {
		const stub = process.env.GBENCH_STUB as string;
		Object.assign(process.env, {
			ANTHROPIC_BASE_URL: stub,
			ANTHROPIC_API_KEY: "stub-not-a-key",
			LANGSMITH_TRACING: "false",
			// short: a package's files pass Windows' 260 characters under a longer one
			GBENCH_HOME: join(scratch, "h"),
		});
		const folder = join(scratch, "app");
		mkdirSync(folder);
		git(
			repository,
			"archive",
			"-o",
			join(scratch, "app.tar"),
			"HEAD:examples/js-graph",
		);
		spawnSync("tar", ["-xf", "app.tar", "-C", "app"], {
			cwd: scratch,
			windowsHide: true,
		});
		git(folder, "init", "-q", "-b", "main");
		git(folder, "add", ".");
		git(folder, "commit", "-qm", "the example");
		const records = Records.open(folder, { clock: () => new Date() });
		const at = { records, folder };
		try {
			// the app's run, kept: its lines read into the records as the instance's intake does
			const app = await runIntakeApp(stub, []);
			expect(app.exitCode).toBe(0);
			const kept = join(records.project.captureFolder);
			mkdirSync(kept, { recursive: true });
			writeFileSync(
				join(kept, "1.jsonl"),
				`${app.lines.map((line) => JSON.stringify(line)).join("\n")}\n`,
			);
			Calls.captured.readNow(records, { folder: kept, isGone: () => true });
			const [entry] = records.entries
				.kept()
				.filter(({ graph }) => graph === "intake_js");
			if (!entry) throw new Error("no entry of intake_js kept");
			const seed = records.entries.seedOf(entry);
			const found = {
				name: "r1",
				graph: "intake_js",
				node: "intake_js",
				namespace: "",
				sourceRun: "r1",
				taskId: entry.entry,
				step: 0,
				input: entry.input,
				asNode: "__start__",
				configurable: entry.configurable,
				startedAt: entry.startedAt,
				calls: 1,
				added: "",
				seed,
			} as CaseRecord;
			await Versions.pinOriginal(at, "HEAD");
			const sender = replaySender(records, at, { safe: [] });
			const target = await sender.check("original", [found]);
			// four replays at once: the case's own seed, which never read w-0 (H-1: nor did the app), two holding w-0 with
			// another text, one holding its namespace whole without it
			const writes = ["profile_writes", "u1"];
			const seedOf = (k: number) =>
				k === 1
					? seed
					: k === 4
						? { ...seed, namespaces: [...seed.namespaces, writes] }
						: {
								...seed,
								items: [
									...seed.items,
									{
										namespace: writes,
										key: "w-0",
										value: { text: `seed ${k}` },
									},
								],
							};
			const samples = await Promise.all(
				[1, 2, 3, 4].map((k) =>
					sender.replay(
						target,
						{ ...found, seed: seedOf(k) },
						`exp:1/r1/original/${k}`,
					),
				),
			);
			// test 4 and 17c: the app's output, the final state a node named after the graph, the same store changes
			const [first] = samples;
			const final = first?.nodes.find(({ node }) => node === "intake_js");
			expect(
				(final?.output as { notes?: string[] } | undefined)?.notes,
			).toEqual(app.output.notes?.[0]);
			const changes = (k: number) =>
				samples[k - 1]?.store?.changes.map(({ key, change, before }) => [
					key,
					change,
					before,
				]);
			const appStore = storeViewOf(
				seed,
				records.entries
					.ofRoot(entry.root)
					.flatMap(({ entry: each }) => records.entries.storeOps(each))
					.sort((one, other) => one.seq - other.seq),
			);
			expect(samples[0]?.store?.changes).toEqual(appStore.changes);
			// the app removed w-0 without reading it: its before not read, never guessed (H-1)
			expect(changes(1)).toContainEqual(["w-0", "remove", undefined]);
			// test 8: each its own seed, none another's writes
			expect(changes(2)).toContainEqual(["w-0", "remove", { text: "seed 2" }]);
			expect(changes(3)).toContainEqual(["w-0", "remove", { text: "seed 3" }]);
			expect(changes(4)?.map(([key]) => key)).not.toContain("w-0");
			expect(first?.store?.seededFrom).toBe("r1");
			// the server's own store untouched
			const held = await fetch(`${target.served.url}/store/items/search`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ namespace_prefix: ["profile_writes"] }),
			}).then((response) => response.json() as Promise<{ items: unknown[] }>);
			expect(held.items).toEqual([]);
			// test 13: the replay ran at the case's start time; 14, 17b: its lines kept with recording off, its model call too
			const [replayed] = records.entries.ofReplay("exp:1/r1/original/1");
			expect(
				(replayed?.configurable.gbench as { at?: string } | undefined)?.at,
			).toBe(entry.startedAt);
			expect(first?.calls.length).toBeGreaterThan(0);
			expect(replayed?.graph).toBe("intake_js");
		} finally {
			await Versions.stop(at, "all");
			records.close();
		}
	},
	600_000,
);
