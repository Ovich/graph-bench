// What a newcomer has before anything runs (verifier-kit "The two environments", fresh): the candidate packed, the
// example project in a git repository of its own, the plugin with its skill pointed at the candidate, shell heads.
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

export const repoRoot = resolve(import.meta.dir, "../..");
/** The JS example a newcomer's project starts from. */
const EXAMPLE_PROJECT = "examples/js-graph";
/** The skill's pinned package, `graph-bench@<version>`, as its npx lines give it. */
const SKILL_PIN = /graph-bench@(\d+\.\d+\.\d+)/g;

export function stop(why: string): never {
	console.error(`fresh: ${why}`);
	process.exit(1);
}

export function gitOrStop(folder: string, ...args: string[]): string {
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

/** The candidate's two tarballs (the main package and this host's binary), packed unless `packedFolder` is given. */
export function packedCandidate(
	candidateFolder: string,
	packedFolder: string | undefined,
): string[] {
	const target = targetFor(process.platform, process.arch);
	if (!target) stop(`no npm target for ${process.platform}-${process.arch}`);
	if (!packedFolder) {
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
	const packed = packedFolder ?? join(repoRoot, "dist/npm");
	const version = rootPackage.version;
	return [
		`graph-bench-${version}.tgz`,
		`graph-bench-${targetName(target)}-${version}.tgz`,
	].map((tarball) => {
		const from = join(packed, tarball);
		if (!existsSync(from)) stop(`${from} missing`);
		const copied = join(candidateFolder, tarball).replaceAll("\\", "/");
		copyFileSync(from, copied);
		return copied;
	});
}

/** The candidate run by npx from its tarballs, the main package and its binary together: no registry, no install. */
export const candidateCommand = (candidate: string[]): string =>
	`npx -y ${candidate.map((tarball) => `--package '${tarball}'`).join(" ")} gbench`;

/** The newcomer's project: the example's tracked files in a git repository of its own, one commit. */
export function newcomerProject(projectFolder: string): void {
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

/** What pointing the plugin's skill at the candidate found: the version it pinned, the files rewritten. */
interface SkillPointed {
	pin: string | null;
	rewrittenFiles: string[];
}

/** Every markdown file under a folder. */
function markdownUnder(folder: string): string[] {
	return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
		const path = join(folder, entry.name);
		if (entry.isDirectory()) return markdownUnder(path);
		return entry.name.endsWith(".md") ? [path] : [];
	});
}

/**
 * The plugin copied from the skill checkout (read only), its skill's `npx -y graph-bench@<pin>` lines rewritten in the
 * copy to run the candidate's tarballs: the newcomer's agent then walks the candidate, never the registry's build.
 */
export function pluginOnCandidate(
	skillCheckout: string,
	pluginFolder: string,
	candidate: string[],
): SkillPointed {
	copyTrackedFiles(skillCheckout, ".", pluginFolder);
	const onCandidate = candidate
		.map((tarball) => `--package '${tarball}'`)
		.join(" ");
	let pin: string | null = null;
	const rewrittenFiles: string[] = [];
	for (const file of markdownUnder(join(pluginFolder, "plugins"))) {
		const text = readFileSync(file, "utf8");
		const rewritten = text.replace(SKILL_PIN, (_pinned, version: string) => {
			pin ??= version;
			return `${onCandidate} gbench`;
		});
		if (rewritten === text) continue;
		writeFileSync(file, rewritten);
		rewrittenFiles.push(file);
	}
	return { pin, rewrittenFiles };
}

/** The shell heads that put a shell in an env: its home, no hub, no key. */
export function writeShellHeads(out: string, home: string): void {
	writeFileSync(
		join(out, "shell-head.sh"),
		`export GBENCH_HOME='${home}'\nexport GBENCH_NO_HUB=1\nunset ANTHROPIC_API_KEY GBENCH_ANTHROPIC_API_KEY\n`,
	);
	writeFileSync(
		join(out, "shell-head.ps1"),
		`$env:GBENCH_HOME = '${home}'\n$env:GBENCH_NO_HUB = '1'\nRemove-Item Env:ANTHROPIC_API_KEY, Env:GBENCH_ANTHROPIC_API_KEY -ErrorAction SilentlyContinue\n`,
	);
}
