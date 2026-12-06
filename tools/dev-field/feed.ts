// `bun run dev:field feed [<scenario>]` (dev tooling, never shipped): scripted runs against the example server through the
// bench's own CLI, from source, so the page of a running `dev:field --examples` fills with fresh data. Every input comes
// from the fixtures in examples/py-graph/src/dev/fixtures/; the same scenario gives the same data every time.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { devHomeEnv } from "./examples-mode";

const fixture = (repo: string, name: string) =>
	JSON.parse(
		readFileSync(
			join(
				repo,
				"examples",
				"py-graph",
				"src",
				"dev",
				"fixtures",
				`${name}.json`,
			),
			"utf8",
		),
	);
const message = (content: string) =>
	JSON.stringify({ messages: [{ role: "user", content }] });

/** One CLI call: its verb and arguments; the scenario's `fails` marks a run expected to end in an error. */
type Step = { args: string[]; expect?: number };
type Scenario = (repo: string) => Step[];

export const SCENARIOS: Record<string, Scenario> = {
	agent: (repo) => {
		const f = fixture(repo, "agent");
		return [
			{ args: ["run", "dev_agent_py", "--input", message(f.question)] },
			{ args: ["run", "dev_agent_py", "--input", message(f.again)] },
		];
	},
	thread: (repo) => {
		const turns: string[] = fixture(repo, "thread").turns;
		return turns.map((turn, index) => ({
			args: [
				"run",
				"dev_thread_py",
				"--input",
				message(turn),
				...(index === 0 ? [] : ["--thread", "@last"]),
			],
		}));
	},
	steps: (repo) => [
		{
			args: [
				"run",
				"dev_steps_py",
				"--input",
				JSON.stringify({ goal: fixture(repo, "steps").goal }),
			],
		},
	],
	// the example's own subgraph graph: its drawing opens with x-ray
	nested: () => [{ args: ["run", "nested_py", "--input", "{}"] }],
	// A lab from a call, sent to the stand-in as its baseline: the Labs screen, with the placeholder key.
	lab: () => [
		{ args: ["lab", "dev_agent_py/r1/0001", "--as", "dev-lab"] },
		{ args: ["resend", "dev-lab", "--n", "1"] },
	],
	// A server that does not answer: an attached URL nothing listens on (the instance only probes it).
	down: () => [{ args: ["attach", "http://127.0.0.1:2199"], expect: 5 }],
	state: () => [{ args: ["run", "dev_state_py", "--input", "{}"] }],
	client: (repo) => [
		{
			args: [
				"run",
				"dev_client_py",
				"--input",
				JSON.stringify({ ask: fixture(repo, "client").ask }),
			],
			expect: 6,
		},
		{ args: ["resume", "dev_client_py/@last", "--value", "yes"] },
	],
	fail: (repo) => [
		{
			args: [
				"run",
				"dev_steps_py",
				"--input",
				JSON.stringify({ goal: fixture(repo, "steps").goal, fail: true }),
			],
			expect: 1,
		},
	],
};
const ALL = [
	"agent",
	"thread",
	"steps",
	"state",
	"client",
	"fail",
	"nested",
	"lab",
	"down",
];

export async function runFeed(
	scenario: string,
	repo: string,
	devHome: string,
): Promise<number> {
	const names = scenario === "all" ? ALL : [scenario];
	const unknown = names.find((name) => !SCENARIOS[name]);
	if (unknown) {
		console.error(`no scenario ${unknown}: ${ALL.join(" | ")} | all`);
		return 2;
	}
	let failed = 0;
	for (const name of names)
		for (const step of (SCENARIOS[name] as Scenario)(repo)) {
			const run = Bun.spawn(
				[
					process.execPath,
					join(repo, "apps", "gbench", "src", "main.ts"),
					...step.args,
				],
				{
					cwd: join(repo, "examples", "py-graph"),
					env: { ...process.env, ...devHomeEnv(devHome) },
					stdout: "pipe",
					stderr: "pipe",
					windowsHide: true,
				},
			);
			const out =
				(await new Response(run.stdout).text()).trim().split("\n")[0] ?? "";
			const code = await run.exited;
			const ok = code === (step.expect ?? 0);
			if (!ok) failed++;
			console.log(
				`${ok ? "ok  " : "FAIL"} ${name}: gbench ${step.args[0]} ${step.args[1]} -> exit ${code} ${out}`,
			);
		}
	return failed === 0 ? 0 : 1;
}
