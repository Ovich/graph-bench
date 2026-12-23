// The project's .env is its server's, never gbench's (F2): what gbench starts from a folder holding one inherits none of
// it, and all of what the caller's shell really set. Run from source as the dev shims run it, and on the built binary
// when GBENCH_BIN names one.
import { afterAll, expect, test } from "bun:test";
import {
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setCap } from "../cost/spending-cap";
import { FILE, recordConversations } from "../experiment/shop.fixture";
import { git, scratchRepository } from "../lib/git-fixture";
import { Records } from "../records";

const entry = join(import.meta.dir, "..", "main.ts");
const fixtures = join(import.meta.dir, "..", "versions", "fixtures").replaceAll(
	"\\",
	"/",
);
const binary = process.env.GBENCH_BIN && resolve(process.env.GBENCH_BIN);
const stops: (() => void)[] = [];
afterAll(() => {
	for (const stop of stops) stop();
}, 60_000);

/** The .env a project's server reads: what gbench, and all it starts, must never take in. */
const plantEnvFile = (folder: string) =>
	writeFileSync(
		join(folder, ".env"),
		"PLANTED=from-the-env-file\nNODE_OPTIONS=--import ./hooks/register.mjs\nGBENCH_ANTHROPIC_API_KEY=planted-not-a-key\n",
	);

/** Runs a gbench in a folder as the caller's shell would: its own home, none of the planted variables. */
const runIn =
	(folder: string, scratch: string) =>
	(program: string[], ...args: string[]) => {
		const environment: Record<string, string | undefined> = {
			...process.env,
			HOME: scratch,
			USERPROFILE: scratch,
			GBENCH_HOME: join(scratch, ".graph-bench"),
			GBENCH_NO_HUB: "1",
			GBENCH_NO_DISCOVER: "1",
			CALLER: "set-in-the-shell",
		};
		for (const name of [
			"NODE_OPTIONS",
			"PLANTED",
			"GBENCH_ANTHROPIC_API_KEY",
			"ANTHROPIC_API_KEY",
		])
			delete environment[name];
		const ran = Bun.spawnSync([...program, ...args], {
			cwd: folder,
			env: environment,
			windowsHide: true,
		});
		return {
			out: ran.stdout.toString(),
			text: `${ran.stdout}${ran.stderr}`,
			exit: ran.exitCode,
		};
	};

/** A graph's subfolder whose .env breaks any Node started elsewhere, and whose install writes what it inherited. */
function project() {
	const { scratch, main } = scratchRepository();
	const graph = join(main, "packages", "graph");
	const records = Records.open(main, {
		home: scratch,
		clock: () => new Date(),
	});
	recordConversations(records, 6, { graph: "agent_js" });
	setCap(records, 5, "go on", new Date().toISOString());
	const { recordsFolder } = records.project;
	records.close();
	writeFileSync(
		join(graph, "experiment.yaml"),
		FILE.replaceAll("shop/", "agent_js/"),
	);
	writeFileSync(
		join(main, "install.mjs"),
		'import { writeFileSync } from "node:fs"; writeFileSync("inherited.json", JSON.stringify([process.env.PLANTED ?? null, process.env.NODE_OPTIONS ?? null, process.env.CALLER ?? null]));\n',
	);
	writeFileSync(
		join(main, "gbench.json"),
		JSON.stringify({
			versions: {
				install: "node install.mjs",
				serve: `"${process.execPath.replaceAll("\\", "/")}" "${fixtures}/fake-agent-server.ts" {port} warming`,
			},
		}),
	);
	git(main, "add", ".");
	git(main, "commit", "-qm", "config");
	plantEnvFile(graph);
	return { run: runIn(graph, scratch), recordsFolder };
}

for (const [name, program] of [
	["from source", ["bun", "--no-env-file", entry]],
	...(binary ? [["the built binary", [binary]] as const] : []),
] as [string, string[]][])
	test(`${name}: a version's install and server inherit nothing of the .env beside the caller, all of the shell's own`, () => {
		const { run, recordsFolder } = project();
		stops.push(() => {
			run(program, "--stop");
		});
		// its stand-in server has no step to replay: installed and started is all this asks of it
		const started = run(program, "start", "experiment.yaml");
		expect(started.text).toContain("not replayable");
		const [worktree = ""] = readdirSync(join(recordsFolder, "versions")).filter(
			(name) => name.startsWith("original-"),
		);
		expect(
			JSON.parse(
				readFileSync(
					join(recordsFolder, "versions", worktree, "inherited.json"),
					"utf8",
				),
			),
		).toEqual([null, null, "set-in-the-shell"]);
		// a lab's key is the shell's alone: one in the project's .env is not found
		expect(run(program).text).toContain(
			"lab sends: off · no GBENCH_ANTHROPIC_API_KEY in this shell",
		);
	}, 90_000);

/**
 * One `bun main.ts` from source, refused: 0.4 to 1.5 s on a Windows runner, coldest first (CI 51316376328, 10 runs). Made
 * after a whole project (a repository, records, commits), it once ran past bun test's 5 s default and was killed
 * (CI 51312897806); the refusal reads the folder's .env alone, and a start gets its own bound, well past the slowest seen.
 */
const COLD_START_LIMIT_MS = 60_000;

test(
	"from source without the flag, where bun already read the .env: refused with the line to run, nothing started",
	() => {
		const scratch = realpathSync.native(
			mkdtempSync(join(tmpdir(), "gbench-env-")),
		);
		plantEnvFile(scratch);
		const refused = runIn(scratch, scratch)(["bun", entry], "record", "on");
		expect(refused.exit).toBe(2);
		expect(refused.text).toContain(`bun --no-env-file ${entry} record on`);
		expect(existsSync(join(scratch, ".graph-bench"))).toBe(false);
	},
	COLD_START_LIMIT_MS,
);
