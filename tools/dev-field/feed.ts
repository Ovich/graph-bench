// `bun run dev:field feed [<scenario>]` (dev tooling, never shipped): scripted runs against the example server through the
// bench's own CLI, from source, so the page of a running `dev:field --examples` fills with fresh data. Every input comes
// from the fixtures in examples/py-graph/src/dev/fixtures/; the same scenario gives the same data every time. The `store`
// and `experiment` feeds run on the JS stack instead (js-stack.ts, js-feeds.ts). Each step's fixture is kept in the dev
// home's fixtures.json, which the verifier kit's env.json reads.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withoutRealKey } from "../real-key.mjs";
import { EXAMPLES_PORTS } from "./config";
import { devHomeEnv, sendEnv } from "./examples-mode";
import { type Context, RUN_ADDRESS, type Step } from "./feed-steps";
import { experimentFeed, storeFeed } from "./js-feeds";
import {
	gbenchArgv,
	type JsStack,
	jsProjectOf,
	jsStackAnswers,
	startJsStack,
} from "./js-stack";
import { judgeWhile } from "./scripted-judge";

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

type Scenario = (repo: string, devHome: string) => Step[];

/** The dev server on 2195 lists the graph, or stops listing it. */
const shifty = async (what: "list" | "unlist") => {
	await fetch(`http://127.0.0.1:${EXAMPLES_PORTS.empty}/_dev/${what}`, {
		method: "POST",
	});
};

const input = (value: unknown) => ["--input", JSON.stringify(value)];

const SCENARIOS: Record<string, Scenario> = {
	agent: (repo) => {
		const f = fixture(repo, "agent");
		return [
			{
				args: ["run", "dev_agent_py", "--input", message(f.question)],
				fixture: "agent",
			},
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
			...(index === turns.length - 1 ? { fixture: "thread" } : {}),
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
			fixture: "steps",
		},
	],
	state: () => [
		{ args: ["run", "dev_state_py", "--input", "{}"], fixture: "state" },
	],
	client: (repo) => [
		{
			args: [
				"run",
				"dev_client_py",
				...input({ ask: fixture(repo, "client").ask }),
			],
			expect: [6],
		},
		{
			args: ["resume", "dev_client_py/@last", "--value", "yes"],
			fixture: "client",
		},
	],
	fail: (repo) => [
		{
			args: [
				"run",
				"dev_steps_py",
				...input({ goal: fixture(repo, "steps").goal, fail: true }),
			],
			expect: [1],
			fixture: "fail",
		},
	],
	// the example's own subgraph graph: its drawing opens with x-ray
	nested: () => [
		{ args: ["run", "nested_py", "--input", "{}"], fixture: "nested" },
	],
	// a 27-node graph: its drawing overflows, so zoom and the minimap show
	wide: () => [
		{ args: ["run", "dev_wide_py", "--input", "{}"], fixture: "wide" },
	],
	// A lab from a call, sent to the stand-in as its baseline: the Labs screen, with the placeholder key.
	lab: () => [
		{ args: ["lab", "dev_agent_py/r1/0001", "--as", "dev-lab"] },
		{
			args: ["resend", "dev-lab", "--n", "1"],
			fixture: "lab",
			address: "lab:dev-lab",
		},
	],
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
			fixture: "refusal",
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
			fixture: "capture-off",
		},
	],
	// A server that does not answer: an attached URL nothing listens on (the instance only probes it).
	down: () => [{ args: ["attach", "http://127.0.0.1:2199"], expect: [5] }],
	// A graph its server no longer lists: dev_wide_py is pointed at the dev server on 2195 while it lists it, then it stops.
	notserved: () => [
		{
			args: ["attach", "dev_wide_py", `http://127.0.0.1:${EXAMPLES_PORTS.py}`],
			// already attached there by --examples: refused as a no-op (exit 2)
			expect: [0, 2],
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
	// The Python store graph (T136b): what gbench says of a Python graph's store, which its hook does not capture.
	"store-py": () => [
		{
			args: ["run", "dev_store_py", ...input({ userId: "u1" })],
			fixture: "store-py",
		},
	],
	store: (_repo, devHome) => storeFeed(devHome),
	experiment: (_repo, devHome) => experimentFeed(devHome),
};
/** The feeds that run in the JS stack's project: the Python hook has no store capture. */
const ON_JS_STACK = new Set(["store", "experiment"]);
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
	"refusal",
	"capture-off",
	"down",
	"notserved",
	"store-py",
	"store",
	"experiment",
];

/** Where a feed runs: its project folder, how gbench is run there, the environment of its calls. */
interface FeedPlace {
	cwd: string;
	gbench: string[];
	env: Record<string, string | undefined>;
	/** The app's own environment for `gbench record -- <app>`: the stand-in's placeholder key. */
	appEnv: Record<string, string>;
}

/** The dev home's fixtures.json: each fixture's address and the project it lives in. */
export type Fixtures = Record<string, { address: string; project: string }>;
const fixturesFileOf = (devHome: string) => join(devHome, "fixtures.json");
export const readFixtures = (devHome: string): Fixtures =>
	existsSync(fixturesFileOf(devHome))
		? (JSON.parse(readFileSync(fixturesFileOf(devHome), "utf8")) as Fixtures)
		: {};

/** How long one step may run, its judging included, before the feed stops it. */
const STEP_MOST_MS = 15 * 60_000;

/** One step run: its exit and output, judged alongside when it asks; stopped, and an error naming it, past `mostMs`. */
export async function stepRun(
	place: FeedPlace,
	args: string[],
	judged: boolean,
	mostMs = STEP_MOST_MS,
) {
	const step = `gbench ${args.join(" ")}`;
	const run = Bun.spawn([...place.gbench, ...args], {
		cwd: place.cwd,
		env: place.env,
		stdout: "pipe",
		stderr: "pipe",
		windowsHide: true,
	});
	const out = Promise.all([
		new Response(run.stdout).text(),
		new Response(run.stderr).text(),
	]).then(([said, errors]) => `${said}${errors}`);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timedOut = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			run.kill();
			reject(
				new Error(
					`${step} still running after ${Math.round(mostMs / 1000)} s: stopped (pid ${run.pid})`,
				),
			);
		}, mostMs);
	});
	const code = run.exited;
	try {
		if (judged) await Promise.race([timedOut, judgeAlongside(place, code)]);
		return {
			out: await Promise.race([timedOut, out]),
			code: await Promise.race([timedOut, code]),
		};
	} catch (error) {
		run.kill();
		throw error instanceof Error && !error.message.startsWith(step)
			? new Error(`${step}: ${error.message}`)
			: error;
	} finally {
		clearTimeout(timer);
	}
}

/** The scripted judge answering what the bench hands out while `code`, the step's exit, is pending. */
function judgeAlongside(place: FeedPlace, code: Promise<number>) {
	return judgeWhile(code, async () => {
		const judge = Bun.spawn([...place.gbench, "judge", "--json"], {
			cwd: place.cwd,
			env: place.env,
			stdout: "pipe",
			stderr: "ignore",
			windowsHide: true,
		});
		const said = await new Response(judge.stdout).text();
		await judge.exited;
		try {
			return (
				(JSON.parse(said) as { data?: { files?: string[] } }).data?.files ?? []
			);
		} catch {
			return [];
		}
	});
}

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
	const py: FeedPlace = {
		cwd: join(repo, "examples", "py-graph"),
		// `capture on` writes the example's .env: gbench never reads it (it refuses to run once it has)
		gbench: gbenchArgv(repo),
		env: { ...process.env, ...devHomeEnv(devHome), ...sendEnv() },
		appEnv: {},
	};
	// the JS stack: the one `verifier/env/up` left running, else one started for these feeds and stopped after them
	let jsStack: JsStack | undefined;
	let js: FeedPlace | undefined;
	if (names.some((name) => ON_JS_STACK.has(name))) {
		const running = await jsStackAnswers();
		if (!running) jsStack = await startJsStack(repo, devHome);
		const stub = `http://127.0.0.1:${jsStack?.stubPort ?? stubPortOfProject(devHome)}`;
		const shell = withoutRealKey(process.env);
		js = {
			cwd: jsProjectOf(devHome),
			gbench: gbenchArgv(repo),
			env: {
				...shell,
				...devHomeEnv(devHome),
				GBENCH_ANTHROPIC_API_KEY: "stub-not-a-key",
				GBENCH_ANTHROPIC_BASE_URL: stub,
			},
			appEnv: {
				ANTHROPIC_API_KEY: "stub-not-a-key",
				ANTHROPIC_API_URL: stub,
				ANTHROPIC_BASE_URL: stub,
				LANGSMITH_TRACING: "false",
			},
		};
	}
	const places = [
		...(names.some((name) => !ON_JS_STACK.has(name)) ? [py] : []),
		...(js ? [js] : []),
	];
	let failed = 0;
	try {
		// recording#D1: the bench keeps nothing while it does not record; the feed records, as an agent told to would
		for (const place of places) {
			const record = Bun.spawnSync(
				[...place.gbench, "record", "on", "--ok", "the dev field records"],
				{ cwd: place.cwd, env: place.env, windowsHide: true },
			);
			console.log(
				`${record.exitCode === 0 ? "ok  " : "FAIL"} record on -> exit ${record.exitCode}`,
			);
		}
		// a first run of a graph has no price yet: it goes only under a cap; the stand-in charges nothing real
		for (const place of places)
			Bun.spawnSync(
				[
					...place.gbench,
					"budget",
					"5",
					"--ok",
					"the dev field sends only to the stand-in",
				],
				{ cwd: place.cwd, env: place.env, windowsHide: true, stdout: "ignore" },
			);
		const fixtures = readFixtures(devHome);
		for (const name of names) {
			const place = ON_JS_STACK.has(name) ? (js as FeedPlace) : py;
			const context: Context = {};
			for (const step of (SCENARIOS[name] as Scenario)(repo, devHome)) {
				await step.before?.(context);
				const args =
					typeof step.args === "function" ? step.args(context) : step.args;
				const { out, code } = await stepRun(
					step.appEnv
						? { ...place, env: { ...place.env, ...place.appEnv } }
						: place,
					args,
					step.judged ?? false,
				);
				step.after?.(out, context);
				const ok = (step.expect ?? [0]).includes(code);
				if (!ok) failed++;
				const address =
					step.address ?? (step.pattern ?? RUN_ADDRESS).exec(out)?.[0];
				if (ok && step.fixture && address) {
					context[step.fixture] = address;
					fixtures[step.fixture] = {
						address,
						project: ON_JS_STACK.has(name) ? "js" : "py",
					};
				}
				console.log(
					`${ok ? "ok  " : "FAIL"} ${name}: gbench ${args.slice(0, 2).join(" ")} -> exit ${code} ${out.trim().split("\n")[0] ?? ""}`,
				);
			}
		}
		writeFileSync(
			fixturesFileOf(devHome),
			`${JSON.stringify(fixtures, null, "\t")}\n`,
		);
	} finally {
		jsStack?.stop();
	}
	return failed === 0 ? 0 : 1;
}

/** The stand-in a running JS stack's project was written for: its .env's URL; an error naming the .env when it has none. */
export function stubPortOfProject(devHome: string): number {
	const envPath = join(jsProjectOf(devHome), ".env");
	const port = /ANTHROPIC_API_URL=http:\/\/127\.0\.0\.1:(\d+)/.exec(
		readFileSync(envPath, "utf8"),
	)?.[1];
	if (port === undefined)
		throw new Error(
			`${envPath} names no stand-in (ANTHROPIC_API_URL=http://127.0.0.1:<port>)`,
		);
	return Number(port);
}
