// The `store` and `experiment` feeds (dev tooling, never shipped): scripted CLI calls in the JS stack's scratch project
// (js-stack.ts), so a verifier finds store capture and experiments in every state without making them. Their inputs are
// written under the dev home, outside the project; the same feed gives the same data every time.
import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { git } from "../../apps/gbench/src/lib/git";
import type { Context, Step } from "./feed-steps";
import { jsProjectOf } from "./js-stack";

/** The thread a seeded run is given (`--thread` with `--seed` takes a UUID, the server's rule). */
const SEEDED_THREAD = "6f1c2b3a-0d4e-4f5a-8b6c-7d8e9f0a1b2c";

/** The feeds' input files: env.json names their folder, for a flow that runs one again. */
export const jsInputsFolderOf = (devHome: string) => join(devHome, "js-in");

const inputsOf = (devHome: string) => {
	const folder = jsInputsFolderOf(devHome);
	mkdirSync(folder, { recursive: true });
	const file = (name: string, value: unknown) => {
		const path = join(folder, name);
		writeFileSync(path, JSON.stringify(value));
		return path;
	};
	return {
		u1: file("u1.json", { userId: "u1" }),
		u2: file("u2.json", { userId: "u2" }),
		u3: file("u3.json", { userId: "u3" }),
		// no userId: intake_js reads ["soft_skills", undefined] and the server refuses the namespace, so the run fails
		noUser: file("no-user.json", {}),
		seedU3: file("seed-u3.json", [
			{
				namespace: ["documents"],
				key: "cv-u3",
				value: { owner: "u3", kind: "cv", text: "Forklift driver" },
			},
			{
				namespace: ["soft_skills", "u3"],
				key: "list",
				value: { skills: ["calm"] },
			},
			{
				namespace: ["profile", "u3"],
				key: "note",
				value: { text: "Drove forklifts on night shifts" },
			},
			{
				namespace: ["profile_writes", "u3"],
				key: "w-0",
				value: { field: "duty", text: "Drove forklifts" },
			},
		]),
		// a namespace given as a string: refused before anything runs
		seedRefused: file("seed-refused.json", [
			{ namespace: "documents", key: "cv-bad" },
		]),
	};
};

/** store: intake_js on the server's store under the hook (reads, profile_reading_js's nested put, a put, a delete), the
 * nested graph served alone, seeded runs (a seed file with `--thread`, a kept run's seed), a seeded run that fails, a seed
 * refused, and the intake app run in-process under `gbench record` (the app-hosted case), then on three threads (the
 * app's conversations of profile_reading_js). */
export const storeFeed = (devHome: string): Step[] => {
	const input = inputsOf(devHome);
	return [
		{
			args: ["run", "intake_js", "--input-file", input.u1],
			fixture: "store-record",
		},
		{ args: ["run", "intake_js", "--input-file", input.u2] },
		{
			args: ["run", "profile_reading_js", "--input-file", input.u1],
			fixture: "store-nested-served",
		},
		{
			args: [
				"run",
				"intake_js",
				"--input-file",
				input.u3,
				"--seed",
				input.seedU3,
				"--thread",
				SEEDED_THREAD,
			],
			fixture: "store-seeded-thread",
		},
		{
			args: (context) => [
				"run",
				"intake_js",
				"--input-file",
				input.u1,
				"--seed",
				context["store-record"] ?? "intake_js/r1",
			],
			fixture: "store-seeded",
		},
		{
			args: [
				"run",
				"intake_js",
				"--input-file",
				input.noUser,
				"--seed",
				input.seedU3,
				"--case",
				"no-user",
			],
			expect: [1],
			fixture: "store-seed-fails",
		},
		{
			args: [
				"run",
				"intake_js",
				"--input-file",
				input.u3,
				"--seed",
				input.seedRefused,
			],
			expect: [2],
			fixture: "store-seed-refused",
			address: input.seedRefused,
		},
		{
			args: ["record", "--", "node", "scripts/intake-app.ts", "invocations=2"],
			appEnv: true,
		},
		{ args: ["show", "intake_js/@last"], fixture: "app-intake" },
		// conversations of the app: profile_reading_js invoked inside intake_js, each on a thread of its own
		...["conv-1", "conv-2", "conv-3"].map((thread) => ({
			args: [
				"record",
				"--",
				"node",
				"scripts/intake-app.ts",
				`thread=${thread}`,
			],
			appEnv: true,
		})),
		{
			args: ["show", "profile_reading_js"],
			fixture: "app-conversations",
			address: "profile_reading_js",
		},
	];
};

/** The runs of a graph the dev home's records hold that ended well, the oldest first. */
function runsKept(devHome: string, graph: string): string[] {
	const [file = ""] = new Glob("**/records.sqlite").scanSync({
		cwd: devHome,
		absolute: true,
		dot: true,
	});
	const records = new Database(file, { readonly: true });
	try {
		return records
			.query<{ name: string }, [string]>(
				"SELECT name FROM runs WHERE graph_id = ? AND status = 'success' ORDER BY started_at",
			)
			.all(graph)
			.map(({ name }) => name);
	} finally {
		records.close();
	}
}

/** An experiment's file under the project's experiments/, untracked: its cases the graph's runs, each named after its own. */
const experimentWritten = (
	devHome: string,
	name: string,
	graph: string,
	text: string,
) => {
	const folder = join(jsProjectOf(devHome), "experiments");
	mkdirSync(folder, { recursive: true });
	const cases = Object.fromEntries(
		runsKept(devHome, graph).map((run) => [
			run,
			{ shows: `what ${run} was given`, run: `${graph}/${run}` },
		]),
	);
	writeFileSync(
		join(folder, name),
		text.replace("cases: {}", `cases: ${JSON.stringify(cases)}`),
	);
};
/**
 * The prompts of the whole-graph experiments (T136d): each holds the stand-in's "[vary]", so its answer and quality follow
 * the prompt, and the scripted judge picks by them. Chosen by their hash against the original's: the better version's
 * quality is clear of the original's by more than the judge's near tie and both jitters (every pair won), the can't-tell
 * version's within it less both jitters (every pair split by position). vary-experiment.test.ts holds the outcomes.
 */
export const VARIED_PROMPTS = {
	original: "[vary] Say what this person did",
	better: "[vary] In plain words, say what this person did",
	cantTell: "[vary] Name what this person did",
	unjudged: "[vary] Say in a few words what this person did",
} as const;
const wholeGraph = (see: string) => `person:
  see: "${see}"
  may pay for: [claude-haiku-5-5]
  work_on: intake_js
agent:
  cases: {}
  safe to replay: all
  better:
    says what they did: "Which profile says more plainly what the person did?"
  must not worsen:
    keeps the facts: { yes or no: "Does the profile keep only facts from the note?" }
`;
const oneCall = `person:
  see: "the note read says what the person did"
  may pay for: [claude-haiku-5-5]
  work_on: profile_reading_js/read_note
agent:
  cases: {}
  safe to replay: [read_note]
  better:
    says what they did: "Which answer says more plainly what the person did?"
  must not worsen:
    short enough: { check: words 1-40 }
`;

/** A version: the prompt of profile_reading_js changed in the work folder `start` named, committed. */
function versionCommitted(devHome: string, worktree: string, prompt: string) {
	promptCommitted(join(jsProjectOf(devHome), worktree), prompt);
}

/** The prompt of profile_reading_js changed in `folder`, a checkout of the scratch project, and committed there. */
function promptCommitted(folder: string, prompt: string) {
	const source = join(folder, "src", "intake", "profile-reading.ts");
	writeFileSync(
		source,
		readFileSync(source, "utf8").replace(
			/model\.invoke\(`[^:`]*: /,
			`model.invoke(\`${prompt}: `,
		),
	);
	git(
		folder,
		"-c",
		"user.name=dev field",
		"-c",
		"user.email=dev-field@localhost",
		"commit",
		"-qm",
		prompt,
		"--",
		source,
	);
}

/** The scratch project's own prompt made the varied original, committed on main once, before the first experiment:
 * every experiment after measures from it (the store feed's runs were recorded before). */
function variedOriginalCommitted(devHome: string) {
	const project = jsProjectOf(devHome);
	const source = join(project, "src", "intake", "profile-reading.ts");
	if (!readFileSync(source, "utf8").includes(VARIED_PROMPTS.original))
		promptCommitted(project, VARIED_PROMPTS.original);
}

/** The work folder `start` asks for, made as its `next:` line says (`git worktree add <folder> -b <branch> <sha>`). */
function workFolderMade(devHome: string, out: string, context: Context) {
	const line = /next: git worktree add (\S+) -b (\S+) (\S+)/.exec(out);
	if (!line) return;
	const [, folder, branch, sha] = line as unknown as string[];
	git(
		jsProjectOf(devHome),
		"worktree",
		"add",
		"-q",
		folder as string,
		"-b",
		branch as string,
		sha as string,
	);
	context.worktree = folder as string;
}

/** The work folder's commit tried on every case recorded, waited for so many minutes. */
const triedOnAll = ({ worktree = "" }: Context, wait: string) => [
	"try",
	worktree,
	"--cases",
	"all",
	"--wait",
	wait,
];

/** experiment: a whole-graph experiment on intake_js started, tried on a better version and on one that can't tell, and
 * finished with its verdicts (judged by the scripted judge, the can't-tell version's pairs split by order); a call
 * experiment on profile_reading_js/read_note started, judged and finished; then a whole-graph experiment started and tried, its version's judge files left waiting, ready for `gbench judge` and `finish`. Needs the
 * `store` feed's kept cases first. */
export const experimentFeed = (devHome: string): Step[] => {
	return [
		{
			before: () => {
				variedOriginalCommitted(devHome);
				experimentWritten(
					devHome,
					"intake_js.yaml",
					"intake_js",
					wholeGraph("the profile written says what the person did"),
				);
			},
			args: ["start", "experiments/intake_js.yaml"],
			fixture: "exp-finished",
			pattern: /exp:\d+/,
			after: (out, context) => workFolderMade(devHome, out, context),
		},
		{
			before: (context) =>
				versionCommitted(
					devHome,
					context.worktree ?? "",
					VARIED_PROMPTS.better,
				),
			args: (context) => triedOnAll(context, "5"),
			judged: true,
		},
		{
			before: (context) =>
				versionCommitted(
					devHome,
					context.worktree ?? "",
					VARIED_PROMPTS.cantTell,
				),
			args: (context) => triedOnAll(context, "5"),
			judged: true,
		},
		{ args: ["finish"] },
		{
			before: () =>
				experimentWritten(devHome, "call.yaml", "profile_reading_js", oneCall),
			args: ["start", "experiments/call.yaml"],
			fixture: "exp-call",
			pattern: /exp:\d+/,
		},
		{ args: ["finish"] },
		{
			before: () =>
				experimentWritten(
					devHome,
					"intake_js-open.yaml",
					"intake_js",
					wholeGraph("the profile written says plainly what the person did"),
				),
			args: ["start", "experiments/intake_js-open.yaml"],
			fixture: "exp-judging",
			pattern: /exp:\d+/,
		},
		{
			before: (context) =>
				versionCommitted(
					devHome,
					context.worktree ?? "",
					VARIED_PROMPTS.unjudged,
				),
			// nobody judges: the bench waits 90 s for a judging agent, then leaves the files for one (exit 4)
			args: (context) => triedOnAll(context, "0"),
			expect: [3, 4],
		},
	];
};
