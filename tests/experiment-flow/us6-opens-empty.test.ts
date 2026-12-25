// An experiment opened before anything of it was recorded (runs-page, Cases are named): `start` on a goal, a step and a list
// of two cases, a run made for each and named, then a version tried on them from a shell, on a server of its own. Each example, its
// model calls on the stand-in for Anthropic, scratch home, $0.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { git } from "../../apps/gbench/src/lib/git-fixture";
import {
	capSet,
	gbenchSession,
	servedExamples,
	skipReasonOf,
} from "../calls-flow/gbench-session";

const repository = resolve(import.meta.dir, "../..");
const STEPS = {
	js: { step: "callModel", source: "src/agent/graph.ts", comment: "//" },
	py: { step: "call_model", source: "src/agent/graph.py", comment: "#" },
} as const;

/** The example as a project of its own, committed. */
function projectIn(folder: string, lang: "js" | "py"): void {
	const tar = join(dirname(folder), "app.tar");
	git(repository, "archive", "-o", tar, `HEAD:examples/${lang}-graph`);
	spawnSync("tar", ["-xf", "app.tar", "-C", "folder"], {
		cwd: dirname(folder),
		windowsHide: true,
	});
	git(folder, "init", "-q", "-b", "main");
	git(folder, "add", ".");
	git(folder, "commit", "-qm", "the example");
}

for (const example of servedExamples) {
	const { lang } = example;
	const { step, source, comment } = STEPS[lang];
	const graph = `agent_${lang}`;
	const skipped = skipReasonOf(example);
	test.skipIf(skipped !== undefined)(
		skipped
			? `${lang}: skipped, ${skipped}`
			: `${lang}: an experiment opens on its list, each case takes the run named for it, and a version is tried on them`,
		async () => {
			// what the version's own server calls: the stand-in, with a placeholder for a key
			Object.assign(process.env, {
				ANTHROPIC_BASE_URL: process.env.GBENCH_STUB,
				ANTHROPIC_API_URL: process.env.GBENCH_STUB,
				ANTHROPIC_API_KEY: "stub-not-a-key",
				LANGSMITH_TRACING: "false",
			});
			const { folder, gbench, inputFile, stop } = gbenchSession();
			projectIn(folder, lang);
			const file = join(folder, "experiment.yaml");
			const goal = `person:
  see: Shorter answers
  work_on: ${graph}/${step}
agent:
  cases:
    greeting: { shows: a greeting }
    evening: { shows: a greeting late in the day }
  may pay for: [claude-haiku-5-5]
  safe to replay: [${step}]
`;
			writeFileSync(file, goal);
			try {
				await gbench("attach", example.url ?? "");
				await capSet({ gbench }, 1);
				// the server draws the graph's steps: one it hasn't is refused before anything runs (rule 9)
				writeFileSync(file, goal.replace(`/${step}\n`, `/${step}x\n`));
				const refused = await gbench("start", "experiment.yaml");
				expect(refused.code).toBe(2);
				expect(refused.out).toMatch(
					new RegExp(`has no step ${step}x; its steps: .*${step}`),
				);
				writeFileSync(file, goal);
				const opened = await gbench("start", "experiment.yaml");
				expect(opened.code).toBe(0);
				expect(opened.out).toContain("exp:1 opened · measured from ");
				expect(opened.out).toContain("0 of 2 cases have their run");
				expect(opened.out).toContain("no rubric yet");

				for (const [name, words] of [
					["greeting", "Hello"],
					["evening", "Good evening"],
				] as const) {
					const input = await inputFile(`${name}.json`, {
						messages: [{ role: "user", content: words }],
					});
					const ran = await gbench("run", graph, "--input-file", input);
					expect(ran.code).toBe(0);
					const [run = ""] = new RegExp(`${graph}/r\\d+`).exec(ran.out) ?? [];
					const filled = await gbench("case", name, run);
					expect(filled.code, filled.out).toBe(0);
					expect(filled.out).toContain(`${name}: ${run}, `);
				}
				const again = await gbench("start", "experiment.yaml");
				expect(again.out).toContain("exp:1 goes on · measured from ");
				expect(again.out).toContain(" · 2 cases");

				const work = join(dirname(folder), "work");
				git(folder, "worktree", "add", "-q", work, "-b", "work", "HEAD");
				appendFileSync(join(work, source), `\n${comment} a version\n`);
				git(work, "commit", "-qam", "a version");
				// the question written once answers were read: a program, no judge
				writeFileSync(
					file,
					`${goal}  better:\n    answer length fits: { check: words 1-40 }\n`,
				);
				const line = ["--cases", "3", "--replays", "1", "--wait", "8"];
				const tried = await gbench("try", work, ...line);
				expect(tried.out).toContain("v1");
				expect(tried.out).toContain(
					"2 cases in all, not 3, no other has a run",
				);
				expect(tried.code, tried.out).toBe(0);
				expect((await gbench("show")).out).toContain("4 replays");
			} finally {
				await stop();
			}
		},
		600_000,
	);
}
