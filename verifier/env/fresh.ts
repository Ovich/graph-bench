// bun verifier/env/fresh.ts --out <dir> [--from <version>] [--packed <dist/npm folder>] [--skill <checkout>]
// The fresh-install environment (verifier-kit "The two environments"): the candidate packed, examples/js-graph copied
// into a temp git repository, an empty bench home, the skill copied into a temp plugin folder with its npx lines on the
// candidate; only the examples' stand-in started, the project's .env pointing at it as a person's would, so the graph
// runs at $0 with no key. The verifier runs the init flows itself (FLOWS.md F-init-fresh).
// With --from <version>, the upgrade environment (F-upgrade): the home made by graph-bench@<version> from npm, its
// runs recorded and the app it hooked left running; the verifier runs the candidate on it.
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import rootPackage from "../../package.json" with { type: "json" };
import { removeRealKeyFromThisProcess } from "../../tools/real-key.mjs";
import { type EnvJson, NEVER_TOUCH, writeEnv } from "./env-json";
import {
	candidateCommand,
	gitOrStop,
	newcomerProject,
	packedCandidate,
	pluginOnCandidate,
	repoRoot,
	stop,
	writeShellHeads,
} from "./newcomer-setup";
import { homeOfPreviousRelease } from "./previous-release";
import { projectOnStandIn } from "./stand-in";

/** The plugin's checkout, read only: its tracked files are copied, nothing is written there. */
const DEFAULT_SKILL_CHECKOUT = "C:/GBENCH/wt/skill-lean";
const USAGE =
	"usage: bun verifier/env/fresh.ts --out <dir> [--from <version>] [--packed <dist/npm folder>] [--skill <checkout>]";

function optionOf(name: string): string | undefined {
	const at = process.argv.indexOf(name);
	return at < 0 ? undefined : process.argv[at + 1];
}

if (import.meta.main) {
	// nothing the env packs, installs or starts reads a real key (T142)
	removeRealKeyFromThisProcess();
	const outOption = optionOf("--out");
	if (!outOption) stop(USAGE);
	const out = resolve(outOption);
	if (existsSync(out) && readdirSync(out).length) stop(`${out} is not empty`);
	const skillCheckout = optionOf("--skill") ?? DEFAULT_SKILL_CHECKOUT;
	if (!existsSync(skillCheckout)) stop(`no skill checkout at ${skillCheckout}`);
	const previousRelease = optionOf("--from");

	const folders = {
		candidate: join(out, "candidate"),
		project: join(out, "project"),
		home: join(out, "home"),
		plugin: join(out, "plugin"),
	};
	for (const folder of Object.values(folders))
		mkdirSync(folder, { recursive: true });

	const candidate = packedCandidate(folders.candidate, optionOf("--packed"));
	newcomerProject(folders.project);
	const skill = pluginOnCandidate(skillCheckout, folders.plugin, candidate);
	writeShellHeads(out, folders.home);

	// the upgrade's previous release serves the project on a stand-in of its own
	const standIn = previousRelease
		? undefined
		: await projectOnStandIn(folders.project, process.env).catch(
				(failure: Error) => stop(failure.message),
			);
	const upgrade = previousRelease
		? await homeOfPreviousRelease(
				previousRelease,
				join(out, "previous-release"),
				folders.project,
				folders.home,
			)
		: undefined;

	const env: EnvJson = {
		kind: upgrade ? "upgrade" : "fresh",
		sha: gitOrStop(repoRoot, "rev-parse", "HEAD").trim(),
		home: folders.home,
		gbench: candidateCommand(candidate),
		page: "",
		ports: {
			page: 0,
			js: upgrade?.ports.js ?? 0,
			py: 0,
			app: 0,
			stub: upgrade?.ports.stub ?? standIn?.port ?? 0,
		},
		pids: upgrade?.pids ?? (standIn ? [standIn.pid] : []),
		fixtures: { runs: upgrade?.runs ?? {}, experiments: {}, labs: {} },
		never_touch: NEVER_TOUCH,
		fresh: {
			project: folders.project,
			plugin: folders.plugin,
			candidate,
			install: `npm install --no-save ${candidate.map((tarball) => `'${tarball}'`).join(" ")}`,
			candidateVersion: rootPackage.version,
			skillPin: skill.pin,
			skillOnCandidate: skill.rewrittenFiles,
		},
		...(upgrade && previousRelease
			? { upgrade: { from: previousRelease, oldGbench: upgrade.oldGbench } }
			: {}),
	};
	writeEnv(join(out, "env.json"), env);
	console.log(`fresh: ${join(out, "env.json")}`);
	if (standIn)
		console.log(
			`fresh: the examples' stand-in on 127.0.0.1:${standIn.port} (pid ${standIn.pid}); project/.env points at it, so the graph runs with no key; down.ts stops it`,
		);
	if (skill.pin)
		console.log(
			`fresh: the skill's graph-bench@${skill.pin} lines run the candidate ${rootPackage.version} in the plugin's copy (${skill.rewrittenFiles.length} files)`,
		);
	if (upgrade)
		console.log(
			`fresh: graph-bench@${previousRelease} made the home: ${Object.keys(upgrade.runs).length} runs, its hooked app on 127.0.0.1:${upgrade.ports.js}, pids ${upgrade.pids.join(" ")}`,
		);
}
