// decide keep through the CLI end to end (node-replay FIX5 T-1): an experiment seeded as its rounds leave it, on 2 cases
// only, its comparison judged whole; the keep is refused, exit 2, naming the too few cases and what to run. A test home,
// dummy words, no model: the judges' answers are written by hand, $0.
import { afterAll, expect, test } from "bun:test";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";

// under the test home when one is set, never the person's
const home = mkdtempSync(
	join(process.env.GBENCH_HOME ?? tmpdir(), "gbench-decide-keep-"),
);
const project = join(home, "project");
mkdirSync(project);
const CASES = ["c1", "c2"];

function gbench(...typed: string[]) {
	const ran = Bun.spawnSync(
		["bun", join(import.meta.dir, "..", "main.ts"), ...typed],
		{
			cwd: project,
			windowsHide: true,
			env: {
				...process.env,
				// the bench's own folder Records.open gives for this home
				GBENCH_HOME: join(home, ".graph-bench"),
				GBENCH_NO_HUB: "1",
				GBENCH_NO_DISCOVER: "1",
				GBENCH_ANTHROPIC_API_KEY: "",
			},
		},
	);
	return {
		exit: ran.exitCode,
		out: ran.stdout.toString(),
		said: `${ran.stdout}${ran.stderr}`,
	};
}

afterAll(() => {
	gbench("--stop");
	rmSync(home, { recursive: true, force: true });
});

function seedTwoCases() {
	const records = Records.open(project, { home, clock: () => new Date() });
	const at = new Date().toISOString();
	for (const [step, name] of CASES.entries())
		records.cases.add({
			name,
			tag: "two",
			graph: "agent_js",
			node: "write",
			namespace: "",
			sourceRun: "r1",
			taskId: `t-${name}`,
			step: step + 1,
			input: { topic: name },
			asNode: "__start__",
			configurable: {},
			startedAt: at,
			calls: 1,
			set: "tuning",
		});
	for (const [name, original] of [
		["original", true],
		["v2", false],
	] as const)
		records.versions.put({
			name,
			ref: name,
			commit: original ? "a41c9e2" : "7d02b11",
			worktree: project,
			original,
			madeWorktree: false,
			changes: [],
		});
	records.close();
}

function holdSamples() {
	const records = Records.open(project, { home, clock: () => new Date() });
	for (const name of CASES)
		for (const version of ["original", "v2"]) {
			const id = `exp:1/${name}/${version}/1`;
			records.samples.add({
				id,
				caseName: name,
				version,
				commit: version === "original" ? "a41c9e2" : "7d02b11",
				nodes: [{ node: "write", output: `${version} dummy words ${name}` }],
				sources: { topic: name },
				calls: [],
				cost: 0,
				cache: { read: 0, write: 0 },
				ms: 1,
			});
			records.experiments.hold(1, {
				caseName: name,
				version,
				k: 1,
				sampleId: id,
			});
		}
	records.close();
}

test("decide keep on a comparison of 2 cases is refused, exit 2, with what to run", () => {
	seedTwoCases();
	const rubric = join(home, "rubric.json");
	writeFileSync(
		rubric,
		JSON.stringify({
			criteria: [
				{ name: "tone", asks: "Which reads warmer?", nodes: ["write"] },
			],
		}),
	);
	const step = (...typed: string[]) => {
		const ran = gbench(...typed);
		expect(ran.exit, ran.said).toBe(0);
		return ran;
	};
	step("experiment", "dummy question", "--cases", "two", "--why", "dummy why");
	step("experiment", "--ok", "dummy ok");
	step("experiment", "--versions", "original,v2");
	step("experiment", "--ok", "dummy ok");
	step("experiment", "--rubric", rubric, "--why", "dummy why");
	step("experiment", "--ok", "dummy ok");
	step("experiment", "--budget", "0", "--why", "dummy why");
	step("experiment", "--ok", "dummy ok");
	step("experiment", "--ok", "dummy yes");
	holdSamples();
	const drawn = JSON.parse(step("compare", "original", "v2", "--json").out) as {
		data: { comparison: { files: { path: string; answers: string }[] } };
	};
	for (const file of drawn.data.comparison.files) {
		const pairs = [
			...new Set(readFileSync(file.path, "utf8").match(/\bp-[0-9a-f]{8}\b/g)),
		];
		writeFileSync(
			file.answers,
			pairs
				.map((pair) => JSON.stringify({ pair, why: "dummy", pick: "tie" }))
				.join("\n"),
		);
	}
	step("compare", "original", "v2");

	const kept = gbench("decide", "v2", "keep", "dummy reason");
	expect(kept.exit, kept.said).toBe(2);
	expect(kept.out).toContain(
		"has too few cases on tone, 2 cases from 1 thread: a verdict needs 6, record 5 more threads",
	);
	expect(kept.out).toContain("next: gbench compare original v2");
}, 120_000);
