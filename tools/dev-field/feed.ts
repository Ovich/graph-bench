// `bun run dev:field feed [<scenario>]` (dev tooling, never shipped): scripted runs against the example server through the
// bench's own CLI, from source, so the page of a running `dev:field --examples` fills with fresh data. Every input comes
// from the fixtures in examples/py-graph/src/dev/fixtures/; the same scenario gives the same data every time.
import {
	appendFileSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { EXAMPLES_PORTS } from "./config";
import { devHomeEnv, sendEnv } from "./examples-mode";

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

/** What a scenario's steps pass on to each other (a lab's folder, say). */
type Context = Record<string, string>;
/** One CLI call; `expect` is its exit code when that is not 0; `after` reads its output. */
type Step = {
	args: string[] | ((context: Context) => string[]);
	expect?: number;
	before?: (context: Context) => void | Promise<void>;
	after?: (out: string, context: Context) => void;
};
type Scenario = (repo: string, devHome: string) => Step[];

/** The dev server on 2195 lists the graph, or stops listing it. */
const shifty = async (what: "list" | "unlist") => {
	await fetch(`http://127.0.0.1:${EXAMPLES_PORTS.empty}/_dev/${what}`, {
		method: "POST",
	});
};

const input = (value: unknown) => ["--input", JSON.stringify(value)];

/** The experiment as a CLI session runs it: a lab from an exact call, a mandate, the human's words (the fixture's), a round, a verdict. */
const experiment: Scenario = (repo, devHome) => {
	const f = fixture(repo, "experiment");
	const lab = `dev-exp-t${Date.now() % 100_000}`;
	const mandateFile = join(devHome, "dev-exp.mandate.json");
	const agent = fixture(repo, "agent");
	return [
		{ args: ["run", "dev_agent_py", "--input", message(agent.question)] },
		{
			args: ["lab", "dev_agent_py/@last/0001", "--as", lab],
			after: (out, context) => {
				context.folder = out.match(/^folder: (.+)$/m)?.[1]?.trim() ?? "";
			},
		},
		{
			args: ["experiment", f.question, "--setup", mandateFile],
			// a draft's every part: the lab its baseline, one case, no self-check in a feed
			before: () =>
				writeFileSync(
					mandateFile,
					JSON.stringify({
						...f.mandate,
						baseline: lab,
						cases: 1,
						self_check: false,
					}),
				),
		},
		{ args: ["experiment", "--agreed", f.agreed] },
		{
			args: ["resend", lab, "--n", "1", "--why", f.why],
			before: (context) => {
				const file = readdirSync(context.folder ?? "").find((name) =>
					name.startsWith("system[0]"),
				);
				if (file)
					appendFileSync(join(context.folder ?? "", file), `\n${f.edit}`);
			},
		},
		{ args: ["verdict", `v:${lab}-2`, "keep", f.holds, "--agreed", f.agreed] },
		{ args: ["experiment", "--end"] },
	];
};

const SCENARIOS: Record<string, Scenario> = {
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
	// plan, a fan-out, a review subgraph, and a write call with thinking and an effort
	steps: (repo) => [
		{
			args: [
				"run",
				"dev_steps_py",
				...input({ goal: fixture(repo, "steps").goal }),
			],
		},
	],
	state: () => [{ args: ["run", "dev_state_py", "--input", "{}"] }],
	client: (repo) => [
		{
			args: [
				"run",
				"dev_client_py",
				...input({ ask: fixture(repo, "client").ask }),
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
				...input({ goal: fixture(repo, "steps").goal, fail: true }),
			],
			expect: 1,
		},
	],
	// the example's own subgraph graph: its drawing opens with x-ray
	nested: () => [{ args: ["run", "nested_py", "--input", "{}"] }],
	// a 27-node graph: its drawing overflows, so zoom and the minimap show
	wide: () => [{ args: ["run", "dev_wide_py", "--input", "{}"] }],
	// A lab from a call, sent to the stand-in as its baseline: the Labs screen, with the placeholder key.
	lab: () => [
		{ args: ["lab", "dev_agent_py/r1/0001", "--as", "dev-lab"] },
		{ args: ["resend", "dev-lab", "--n", "1"] },
	],
	experiment,
	// A call that ends `stop_reason: refusal` part-way through its JSON: the stop column, the stop line, the run header.
	refusal: (repo) => [
		{
			args: [
				"run",
				"dev_refusal_py",
				...input({
					messages: [{ role: "user", content: fixture(repo, "refusal").ask }],
				}),
			],
		},
	],
	// A call the capture hook does not see, so its calls come from the stream: `capture: exact 0/1`, the capture-off notice.
	"capture-off": (repo) => [
		{
			args: [
				"run",
				"dev_capture_off_py",
				...input({
					messages: [
						{ role: "user", content: fixture(repo, "capture_off").ask },
					],
				}),
			],
		},
	],
	// A server that does not answer: an attached URL nothing listens on (the instance only probes it).
	down: () => [{ args: ["attach", "http://127.0.0.1:2199"], expect: 5 }],
	// A graph its server no longer lists: dev_wide_py is pointed at the dev server on 2195 while it lists it, then it stops.
	notserved: () => [
		{
			args: ["attach", "dev_wide_py", `http://127.0.0.1:${EXAMPLES_PORTS.py}`],
		},
		{
			before: () => shifty("list"),
			args: [
				"attach",
				"dev_wide_py",
				`http://127.0.0.1:${EXAMPLES_PORTS.empty}`,
			],
		},
		{
			before: async () => {
				await shifty("unlist");
				await Bun.sleep(3_000);
			},
			args: ["show", "dev_wide_py"],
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
	"wide",
	"lab",
	"experiment",
	"refusal",
	"capture-off",
	"down",
	"notserved",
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
	// recording#D1: the bench keeps nothing while it does not record; the feed records, as an agent told to would
	const record = Bun.spawnSync(
		[
			process.execPath,
			join(repo, "apps", "gbench", "src", "main.ts"),
			"record",
			"on",
		],
		{
			cwd: join(repo, "examples", "py-graph"),
			env: { ...process.env, ...devHomeEnv(devHome) },
			windowsHide: true,
		},
	);
	console.log(
		`${record.exitCode === 0 ? "ok  " : "FAIL"} record on -> exit ${record.exitCode}`,
	);
	for (const name of names) {
		const context: Context = {};
		for (const step of (SCENARIOS[name] as Scenario)(repo, devHome)) {
			await step.before?.(context);
			const args =
				typeof step.args === "function" ? step.args(context) : step.args;
			const run = Bun.spawn(
				[
					process.execPath,
					join(repo, "apps", "gbench", "src", "main.ts"),
					...args,
				],
				{
					cwd: join(repo, "examples", "py-graph"),
					env: { ...process.env, ...devHomeEnv(devHome), ...sendEnv() },
					stdout: "pipe",
					stderr: "pipe",
					windowsHide: true,
				},
			);
			const all = await new Response(run.stdout).text();
			const code = await run.exited;
			step.after?.(all, context);
			const ok = code === (step.expect ?? 0);
			if (!ok) failed++;
			console.log(
				`${ok ? "ok  " : "FAIL"} ${name}: gbench ${args[0]} ${args[1]} -> exit ${code} ${all.trim().split("\n")[0] ?? ""}`,
			);
		}
	}
	return failed === 0 ? 0 : 1;
}
