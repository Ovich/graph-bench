// Experiment 1 as its file, its replays and its judges would leave it, seeded into a project's records before its
// instance starts (one-design#D21): the components gate and the regression checklist's specs read the same.
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../..");
const experimentEntry = join(root, "apps/gbench/src/experiment");
const compareEntry = join(root, "apps/gbench/src/compare");
const gitEntry = join(root, "apps/gbench/src/lib/git");

/**
 * Experiment 1 as its file, its replays and its judges would leave it: six cases of agent_js's callModel from the recorded
 * run \`ok\`, the original and v1 four times a case, a comparison whose judges answer from files written here, each read whole (T49: a
 * partial read is not counted), the two orders split on the first pairs, a decision, and the pairs offered to label. No version server is started: the screens
 * read the records alone.
 */
export const seededExperiment = `const at = new Date().toISOString();
const { judgedOf } = await import(${JSON.stringify(`${experimentEntry}/reading/experiment-state`)});
const { offerLabels } = await import(${JSON.stringify(`${experimentEntry}/labels`)});
const { Compare } = await import(${JSON.stringify(compareEntry)});
const { readFileSync, writeFileSync } = await import("node:fs");
const { Work } = await import(${JSON.stringify(`${experimentEntry}/work`)});
const handToPanel = (path) => { Work.handed(records).set(path, { at: 0, times: 0 }); Work.keepHanded(records); };
const { git: gitAnswer } = await import(${JSON.stringify(gitEntry)});
const git = (...words) => gitAnswer(".", "-c", "user.email=e2e@localhost", "-c", "user.name=e2e", ...words).output.trim();
const committed = (said) => {
	writeFileSync("prompt.txt", said + "\\n");
	git("add", "prompt.txt");
	git("commit", "-qm", said);
	return git("rev-parse", "HEAD");
};
git("init", "-q");
const [before, after] = ["count them one by one", "say the number"].map(committed);
const cases = ["c1", "c2", "c3", "c4", "c5", "c6"];
for (const [k, name] of cases.entries())
	records.cases.fill({ name, graph: "agent_js", node: "callModel", namespace: "", sourceRun: "ok", taskId: "t-" + name, step: k + 1, input: { messages: [{ type: "human", content: "count the words in case " + name }] }, asNode: "__start__", configurable: {}, startedAt: at, calls: 1 });
records.versions.put({ name: "original", ref: "HEAD", commit: before, worktree: process.cwd(), original: true });
records.versions.put({ name: "v1", ref: "shorter", commit: after, worktree: process.cwd(), why: "a shorter answer", original: false });
const asked = [{ name: "clear", asks: "Which answers more plainly?", grader: "pairwise", nodes: ["callModel"] }, { name: "short", asks: "words 1-12", grader: "programmatic", check: "words 1-12", nodes: ["callModel"], guardrail: true }];
const read = { see: "An answer as plain, in fewer words", workOn: { graph: "agent_js", step: "callModel" }, cases: Object.fromEntries(cases.map((name) => [name, { shows: "counts the words in case " + name }])), better: [asked[0]], mustNotWorsen: [asked[1]], safeToReplay: ["callModel"], disputed: [], by: { see: "person", clear: "agent" } };
records.experiments.add(read.see, { file: { path: "experiment.yaml", read }, asked: { v1: { waves: [{ at, cases, replays: 4 }] } }, versions: ["original", "v1"], original: before, rubric: { criteria: asked, at } });
for (const name of cases)
	for (const [version, said] of [["original", "There are six words in it, counted one by one."], ["v1", "Six words."]])
		for (const k of [1, 2, 3, 4]) {
			const id = "exp:1/" + name + "/" + version + "/" + k;
			records.samples.add({ id, caseName: name, version, commit: version === "v1" ? after : before, nodes: [{ node: "callModel", output: { messages: [{ type: "ai", content: said + " (" + name + ", " + k + ")" }] }, at: 0, ms: 300 }], sources: { messages: [{ type: "human", content: "count the words in case " + name }] }, calls: [{ node: "callModel", step: "callModel", model: "claude-haiku-5-5", usage: { input: 40, output: 8 }, cost: 0.00001, cache: { read: 0, write: 0 } }], cost: 0.00001, cache: { read: 0, write: 0 }, ms: 300 });
			records.experiments.hold(1, { caseName: name, version, k, sampleId: id });
		}
const experiment = records.experiments.get(1);
const drawn = Compare.drawn({ records }, judgedOf(records, experiment), { a: "original", b: "v1" });
for (const { path, answers } of drawn.setup.files) {
	handToPanel(path);
	const pairs = [...new Set(readFileSync(path, "utf8").match(/\\bp-[0-9a-f]{8}\\b/g))];
	writeFileSync(answers, pairs.map((pair, n) => JSON.stringify({ pair, read: "whole", why: "plainer", pick: n < 2 ? "A" : "B" })).join("\\n"));
}
Compare.readJudgesNow(records);
records.decisions.add(1, { version: "v1", kind: "not confirmed", reason: "plainer on most cases, judged once", comparison: drawn.n });
offerLabels(records, experiment);`;
