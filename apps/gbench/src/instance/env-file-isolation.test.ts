// The project's .env is its server's, never gbench's (F2): what gbench starts from a folder holding one inherits none of
// it, and all of what the caller's shell really set. Run from source as the dev shims run it, and on the built binary
// when GBENCH_BIN names one.
import { afterAll, expect, test } from "bun:test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setDailyBudget } from "../cost/daily-budget";
import { FILE, listOf, recordConversations } from "../experiment/shop.fixture";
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

/** A graph's subfolder whose .env breaks any Node started elsewhere, and whose install writes what it inherited. */
function project() {
	const { scratch, main } = scratchRepository();
	const graph = join(main, "packages", "graph");
	const home = join(scratch, ".graph-bench");
	const records = Records.open(main, {
		home: scratch,
		clock: () => new Date(),
	});
	recordConversations(records, 6, { graph: "agent_js" });
	setDailyBudget(records, 5, "go on", new Date().toISOString());
	const { recordsFolder } = records.project;
	records.close();
	writeFileSync(
		join(graph, "experiment.yaml"),
		FILE.replaceAll("shop/", "agent_js/").replace(
			"  cases: {}\n",
			listOf(["r1", "r2"], "agent_js"),
		),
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
	const version = join(scratch, "v1");
	git(main, "worktree", "add", "-q", "-b", "v1", version);
	writeFileSync(join(version, "reply.txt"), "changed");
	git(version, "add", ".");
	git(version, "commit", "-qm", "changed");
	writeFileSync(
		join(graph, ".env"),
		"PLANTED=from-the-env-file\nNODE_OPTIONS=--import ./hooks/register.mjs\nGBENCH_ANTHROPIC_API_KEY=planted-not-a-key\n",
	);
	const run = (program: string[], ...args: string[]) => {
		const environment: Record<string, string | undefined> = {
			...process.env,
			HOME: scratch,
			USERPROFILE: scratch,
			GBENCH_HOME: home,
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
			cwd: graph,
			env: environment,
			windowsHide: true,
		});
		return {
			out: ran.stdout.toString(),
			text: `${ran.stdout}${ran.stderr}`,
			exit: ran.exitCode,
		};
	};
	return { run, recordsFolder, version };
}

for (const [name, program] of [
	["from source", ["bun", "--no-env-file", entry]],
	...(binary ? [["the built binary", [binary]] as const] : []),
] as [string, string[]][])
	test(`${name}: a version's install and server inherit nothing of the .env beside the caller, all of the shell's own`, () => {
		const { run, recordsFolder, version } = project();
		stops.push(() => {
			run(program, "--stop");
		});
		run(program, "start", "experiment.yaml");
		// its stand-in server has no step to replay: installed and started is all this asks of it
		const tried = run(program, "try", version, "--cases", "1");
		expect(tried.text).toContain("not replayable");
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
		// a lab's key is the shell's or the bench's own file's: one in the project's .env is not found
		expect(run(program).text).toContain(
			"lab sends: off · no GBENCH_ANTHROPIC_API_KEY in this shell",
		);
	}, 90_000);

test("from source without the flag, where bun already read the .env: refused with the line to run, nothing started", () => {
	const { run } = project();
	const refused = run(["bun", entry], "record");
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain(`bun --no-env-file ${entry} record`);
});
