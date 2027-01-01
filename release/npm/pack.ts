// bun run pack:npm [--only <os>-<cpu>]: builds the page once, cross-compiles each target's binary and packs
// six npm packages into dist/npm/*.tgz (npm-package §3, D6, D9). Publishes nothing.
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import rootPackage from "../../package.json" with { type: "json" };
import { type BinaryChecksum, checksumLines, sha256Of } from "./checksums";
import { copyHookSources } from "./hook-copies";
import { markExecutableInTarball } from "./tarball-modes";
import { TARGETS, type Target, targetName } from "./targets";

const repoRoot = resolve(import.meta.dir, "../..");
const packedFolder = join(repoRoot, "dist/npm");
const version = rootPackage.version;
const description =
	"A local bench for LangGraph apps: see every run down to each model call, its cost and cache, and know whether a change made it better. Your recorded runs are replayed on each version and judged blind. Driven by a coding agent, watched on a page.";
const repository = {
	type: "git",
	url: "git+https://github.com/Ovich/graph-bench.git",
};
const keywords = [
	"langgraph",
	"langchain",
	"llm",
	"ai-agents",
	"agent-development",
	"developer-tools",
	"debugging",
	"observability",
	"prompt-caching",
	"anthropic",
	"claude",
	"cli",
];

function runOrExit(command: string[], failure: string): void {
	const run = Bun.spawnSync(command, {
		cwd: repoRoot,
		stdout: "inherit",
		stderr: "inherit",
		windowsHide: true,
	});
	if (run.exitCode !== 0) {
		console.error(`pack:npm: ${failure}`);
		process.exit(1);
	}
}

function writeJson(path: string, value: unknown): void {
	writeFileSync(path, `${JSON.stringify(value, null, "\t")}\n`);
}

function targetsAsked(): readonly Target[] {
	const onlyAt = process.argv.indexOf("--only");
	if (onlyAt < 0) return TARGETS;
	const asked = process.argv[onlyAt + 1];
	const target = TARGETS.find((row) => targetName(row) === asked);
	if (!target) {
		console.error(
			`pack:npm: --only takes one of ${TARGETS.map(targetName).join(", ")}`,
		);
		process.exit(1);
	}
	return [target];
}

const binaryChecksums: BinaryChecksum[] = [];

function compileTargetPackage(target: Target): string {
	const folder = join(packedFolder, targetName(target));
	mkdirSync(join(folder, "bin"), { recursive: true });
	runOrExit(
		[
			"bun",
			"build",
			"--compile",
			"--no-compile-autoload-dotenv",
			"--no-compile-autoload-bunfig",
			"--minify",
			"--define",
			`process.env.NODE_ENV="production"`,
			`--target=${target.bun}`,
			"apps/gbench/src/main.ts",
			// the page's thread, a file of its own in the binary (apps/gbench/src/page/index.ts)
			"apps/gbench/src/page/page-thread.ts",
			"--outfile",
			join(folder, "bin", target.bin),
		],
		`the ${targetName(target)} binary did not compile`,
	);
	binaryChecksums.push({
		platform: targetName(target),
		pkg: target.pkg,
		file: target.bin,
		sha256: sha256Of(join(folder, "bin", target.bin)),
	});
	writeJson(join(folder, "package.json"), {
		name: target.pkg,
		version,
		description: `${description} (the ${targetName(target)} binary)`,
		os: [target.os],
		cpu: [target.cpu],
		files: ["bin"],
		preferUnplugged: true,
		license: "MIT",
		repository,
	});
	copyFileSync(join(repoRoot, "LICENSE"), join(folder, "LICENSE"));
	return folder;
}

function stageMainPackage(): string {
	const folder = join(packedFolder, "graph-bench");
	const launcher = join(import.meta.dir, "launcher");
	mkdirSync(join(folder, "bin"), { recursive: true });
	for (const file of ["gbench.cjs", "targets.json"])
		copyFileSync(join(launcher, file), join(folder, "bin", file));
	copyFileSync(join(launcher, "README.md"), join(folder, "README.md"));
	copyHookSources(folder);
	copyFileSync(join(repoRoot, "LICENSE"), join(folder, "LICENSE"));
	writeJson(join(folder, "package.json"), {
		name: "graph-bench",
		version,
		description,
		keywords,
		bin: { gbench: "bin/gbench.cjs" },
		optionalDependencies: Object.fromEntries(
			TARGETS.map((target) => [target.pkg, version]),
		),
		engines: { node: ">=18" },
		license: "MIT",
		repository,
	});
	return folder;
}

const asked = targetsAsked();
rmSync(packedFolder, { recursive: true, force: true });
runOrExit(
	["bun", "run", "--filter", "@graph-bench/page", "build"],
	"the page did not build",
);
const packageFolders = [...asked.map(compileTargetPackage), stageMainPackage()];
const npm = Bun.which("npm");
if (!npm) {
	console.error("pack:npm: npm is not on PATH");
	process.exit(1);
}
for (const folder of packageFolders)
	runOrExit(
		[npm, "pack", folder, "--pack-destination", packedFolder],
		`npm pack failed for ${folder}`,
	);
for (const target of asked)
	if (target.bin === "gbench")
		markExecutableInTarball(
			join(packedFolder, `graph-bench-${targetName(target)}-${version}.tgz`),
			`package/bin/${target.bin}`,
		);
writeFileSync(join(packedFolder, "SHA256SUMS"), checksumLines(binaryChecksums));
console.log(`pack:npm: ${packageFolders.length} tarballs in ${packedFolder}`);
