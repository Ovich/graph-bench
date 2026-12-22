// bun verifier/env/fresh.ts --out <dir> [--packed <dist/npm folder>] [--skill <checkout>]: the fresh-install
// environment (verifier-kit "The two environments"). A plugin fresh install, nothing started: the candidate packed,
// examples/js-graph copied into a temp git repository, an empty bench home, the skill copied into a temp plugin folder.
// Then env.json, kind "fresh". The verifier runs the init flows itself (FLOWS.md F-init-fresh).
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { git } from "../../apps/gbench/src/lib/git";
import rootPackage from "../../package.json" with { type: "json" };
import { targetFor, targetName } from "../../release/npm/targets";
import { type EnvJson, NEVER_TOUCH, writeEnv } from "./env-json";

const repoRoot = resolve(import.meta.dir, "../..");
/** The plugin's checkout, read only: its tracked files are copied, nothing is written there. */
const DEFAULT_SKILL_CHECKOUT = "C:/GBENCH/wt/skill-lean";
/** The JS example a newcomer's project starts from. */
const EXAMPLE_PROJECT = "examples/js-graph";
/** The skill's pinned line, `npx -y graph-bench@<version>`. */
const SKILL_PIN = /graph-bench@(\d+\.\d+\.\d+)/;

function optionOf(name: string): string | undefined {
	const at = process.argv.indexOf(name);
	return at < 0 ? undefined : process.argv[at + 1];
}

function stop(why: string): never {
	console.error(`fresh: ${why}`);
	process.exit(1);
}

function gitOrStop(folder: string, ...args: string[]): string {
	const { isDone, output, refusal } = git(folder, ...args);
	if (!isDone) stop(`git ${args.join(" ")} in ${folder}: ${refusal}`);
	return output;
}

/** Copies the files git tracks under `path` of `checkout` (no node_modules, no build output) into `target`. */
function copyTrackedFiles(
	checkout: string,
	path: string,
	target: string,
): void {
	const files = gitOrStop(checkout, "ls-files", "-z", "--", path)
		.split("\0")
		.filter(Boolean);
	for (const file of files) {
		const underTarget = path === "." ? file : file.slice(path.length + 1);
		const copied = join(target, underTarget);
		mkdirSync(dirname(copied), { recursive: true });
		copyFileSync(join(checkout, file), copied);
	}
}

/** The candidate's two tarballs (the main package and this host's binary), packed unless `--packed` names a folder. */
function packedCandidate(candidateFolder: string): string[] {
	const target = targetFor(process.platform, process.arch);
	if (!target) stop(`no npm target for ${process.platform}-${process.arch}`);
	const givenPacked = optionOf("--packed");
	if (!givenPacked) {
		const pack = Bun.spawnSync(
			["bun", "run", "pack:npm", "--only", targetName(target)],
			{
				cwd: repoRoot,
				stdout: "inherit",
				stderr: "inherit",
				windowsHide: true,
			},
		);
		if (pack.exitCode !== 0) stop("bun run pack:npm failed");
	}
	const packedFolder = givenPacked ?? join(repoRoot, "dist/npm");
	const version = rootPackage.version;
	return [
		`graph-bench-${version}.tgz`,
		`graph-bench-${targetName(target)}-${version}.tgz`,
	].map((tarball) => {
		const packed = join(packedFolder, tarball);
		if (!existsSync(packed)) stop(`${packed} missing`);
		const copied = join(candidateFolder, tarball);
		copyFileSync(packed, copied);
		return copied;
	});
}

/** The newcomer's project: the example's tracked files in a git repository of its own, one commit. */
function newcomerProject(projectFolder: string): void {
	copyTrackedFiles(repoRoot, EXAMPLE_PROJECT, projectFolder);
	gitOrStop(projectFolder, "init", "-q");
	gitOrStop(projectFolder, "add", "-A");
	gitOrStop(
		projectFolder,
		"-c",
		"user.name=newcomer",
		"-c",
		"user.email=newcomer@example.invalid",
		"commit",
		"-q",
		"-m",
		"the project before graph-bench",
	);
}

/** The version the skill's guide pins, if it pins one. */
function skillPinOf(pluginFolder: string): string | null {
	const skills = join(pluginFolder, "plugins/graph-bench/skills");
	if (!existsSync(skills)) return null;
	for (const skill of readdirSync(skills)) {
		const guide = join(skills, skill, "SKILL.md");
		if (!existsSync(guide)) continue;
		const pin = SKILL_PIN.exec(readFileSync(guide, "utf8"));
		if (pin?.[1]) return pin[1];
	}
	return null;
}

/** The shell heads that put a shell in this env: its home, no hub, no key. */
function writeShellHeads(out: string, home: string): void {
	writeFileSync(
		join(out, "shell-head.sh"),
		`export GBENCH_HOME='${home}'\nexport GBENCH_NO_HUB=1\nunset ANTHROPIC_API_KEY GBENCH_ANTHROPIC_API_KEY\n`,
	);
	writeFileSync(
		join(out, "shell-head.ps1"),
		`$env:GBENCH_HOME = '${home}'\n$env:GBENCH_NO_HUB = '1'\nRemove-Item Env:ANTHROPIC_API_KEY, Env:GBENCH_ANTHROPIC_API_KEY -ErrorAction SilentlyContinue\n`,
	);
}

if (import.meta.main) {
	const outOption = optionOf("--out");
	if (!outOption)
		stop(
			"usage: bun verifier/env/fresh.ts --out <dir> [--packed <dist/npm folder>] [--skill <checkout>]",
		);
	const out = resolve(outOption);
	if (existsSync(out) && readdirSync(out).length) stop(`${out} is not empty`);
	const skillCheckout = optionOf("--skill") ?? DEFAULT_SKILL_CHECKOUT;
	if (!existsSync(skillCheckout)) stop(`no skill checkout at ${skillCheckout}`);

	const folders = {
		candidate: join(out, "candidate"),
		project: join(out, "project"),
		home: join(out, "home"),
		plugin: join(out, "plugin"),
	};
	for (const folder of Object.values(folders))
		mkdirSync(folder, { recursive: true });

	const candidate = packedCandidate(folders.candidate);
	newcomerProject(folders.project);
	copyTrackedFiles(skillCheckout, ".", folders.plugin);
	writeShellHeads(out, folders.home);

	const skillPin = skillPinOf(folders.plugin);
	const env: EnvJson = {
		kind: "fresh",
		sha: gitOrStop(repoRoot, "rev-parse", "HEAD").trim(),
		home: folders.home,
		gbench: "npx gbench",
		page: "",
		ports: { page: 0, js: 0, py: 0, app: 0, stub: 0 },
		pids: [],
		fixtures: { runs: {}, experiments: {}, labs: {} },
		never_touch: NEVER_TOUCH,
		fresh: {
			project: folders.project,
			plugin: folders.plugin,
			candidate,
			install: `npm install --no-save ${candidate.map((tarball) => `'${tarball}'`).join(" ")}`,
			candidateVersion: rootPackage.version,
			skillPin,
		},
	};
	writeEnv(join(out, "env.json"), env);
	console.log(`fresh: ${join(out, "env.json")}`);
	if (skillPin && skillPin !== rootPackage.version)
		console.log(
			`fresh: the skill pins graph-bench@${skillPin}, the candidate is ${rootPackage.version}: the skill's npx line fetches the registry's build, not the candidate`,
		);
}
