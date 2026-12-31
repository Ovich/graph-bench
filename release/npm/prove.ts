// bun run prove:npm [--docker]: installs the packed tarballs into a scratch folder and runs gbench from there,
// on this machine, or with --docker as linux-x64 inside node:22-bookworm (npm-package §3, D12). One line per check,
// exit 1 on the first that fails. The instance runs with a home of its own and is stopped by its own --stop.
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import rootPackage from "../../package.json" with { type: "json" };
import { type Target, targetFor, targetName } from "./targets";

const repoRoot = resolve(import.meta.dir, "../..");
const packedFolder = join(repoRoot, "dist/npm");
const version = rootPackage.version;
const linuxImage = "node:22-bookworm";
const scratchPackageJson = '{ "name": "gbench-prove", "private": true }';

/** One run of `npx gbench …` in the scratch project: the exits it may give, what its output must hold. */
interface GbenchCheck {
	args: string[];
	exits: number[];
	prints: string;
	/** After it, the page address it printed answers 200, and its state behind it (`page`), or nothing answers on that port (`gone`). */
	thenPage?: "page" | "gone";
}

const gbenchChecks: GbenchCheck[] = [
	{
		args: ["--version"],
		exits: [0],
		prints: `^gbench ${version.replaceAll(".", "\\.")}$`,
	},
	{ args: ["--help"], exits: [0], prints: "^usage:" },
	{
		args: [],
		exits: [0],
		prints: "^page http://localhost:[0-9]+/",
		thenPage: "page",
	},
	// 5: no Agent Server answers beside the scratch project, doctor's documented exit for it
	{
		args: ["doctor"],
		exits: [0, 5],
		prints: "^instance +port [0-9]+ +running",
	},
	{ args: ["--stop"], exits: [0], prints: "^stopped", thenPage: "gone" },
];

/**
 * As on CI: no index, which outlives `--stop` and would answer for the page it links to, or take the port of the one
 * the person has; and no look for the servers of this machine.
 */
const aloneHere = { GBENCH_NO_HUB: "1", GBENCH_NO_DISCOVER: "1" };

/** What the page's thread has to answer: the page, and what it hands on to the bench. */
const pageReads = [
	{ path: "/", name: "the page link" },
	{ path: "/api/state", name: "the page's /api/state" },
];

const pageLinkPattern = /http:\/\/(localhost|127\.0\.0\.1):[0-9]+\/\S*/;

function tarballsFor(target: Target): string[] {
	const tarballs = [
		`graph-bench-${version}.tgz`,
		`graph-bench-${targetName(target)}-${version}.tgz`,
	];
	for (const tarball of tarballs)
		if (!existsSync(join(packedFolder, tarball)))
			fail(`${tarball} in dist/npm`, "missing: run bun run pack:npm first");
	return tarballs;
}

function pass(check: string): void {
	console.log(`ok    ${check}`);
}

/** A check that failed; thrown so the instance is stopped and the scratch folder removed on the way out. */
class ProofFailed extends Error {}

function fail(check: string, detail: string): never {
	throw new ProofFailed(`FAIL  ${check}\n${detail}`);
}

function lineOf(check: GbenchCheck): string {
	return ["npx gbench", ...check.args].join(" ");
}

/**
 * Node source printing what a path at the page's plain address answers (index#1242 A: no token, no session), or `none` when
 * nothing listens; run by `node -e` here and in the container alike.
 */
const pageStatusScript = `fetch(new URL(process.argv[2] ?? "/", process.argv[1]), { signal: AbortSignal.timeout(5000) })
	.then((page) => console.log(page.status), () => console.log("none"));`;

function pageStatus(link: string, path = "/"): string {
	return Bun.spawnSync(["node", "-e", pageStatusScript, link, path], {
		windowsHide: true,
	})
		.stdout.toString()
		.trim();
}

function proveOnThisMachine(): void {
	const target = targetFor(process.platform, process.arch);
	if (!target)
		fail(
			"this machine",
			`graph-bench has no target for ${process.platform}-${process.arch}`,
		);
	const tarballs = tarballsFor(target);
	const npm = Bun.which("npm");
	const npx = Bun.which("npx");
	if (!npm || !npx) fail("npm and npx on PATH", "not found");
	const scratch = mkdtempSync(join(tmpdir(), "gbench-prove-"));
	const project = join(scratch, "project");
	mkdirSync(project);
	writeFileSync(join(project, "package.json"), `${scratchPackageJson}\n`);
	const { GBENCH_BINARY: _, ...inherited } = process.env;
	const env = {
		...inherited,
		...aloneHere,
		HOME: scratch,
		USERPROFILE: scratch,
	};
	const runInProject = (command: string[]) =>
		Bun.spawnSync(command, { cwd: project, env, windowsHide: true });
	let instanceRunning = false;
	try {
		const install = runInProject([
			npm,
			"install",
			...tarballs.map((tarball) => join(packedFolder, tarball)),
		]);
		if (install.exitCode !== 0)
			fail("npm install the tarballs", install.stderr.toString());
		pass(`npm install ${tarballs.join(" ")}`);
		let pageLink = "";
		for (const check of gbenchChecks) {
			// to a file, not a pipe: the instance the bare verb starts outlives the run and would hold a pipe open
			const outputFile = join(scratch, "gbench-output.txt");
			const run = Bun.spawnSync([npx, "gbench", ...check.args], {
				cwd: project,
				env,
				stdout: Bun.file(outputFile),
				stderr: Bun.file(outputFile),
				windowsHide: true,
			});
			const output = readFileSync(outputFile, "utf8").trim();
			if (!check.exits.includes(run.exitCode ?? -1))
				fail(lineOf(check), `exit ${run.exitCode}\n${output}`);
			if (!new RegExp(check.prints, "m").test(output))
				fail(lineOf(check), `no /${check.prints}/ in:\n${output}`);
			pass(`${lineOf(check)}  (exit ${run.exitCode})`);
			if (check.thenPage === "page") {
				instanceRunning = true;
				pageLink = pageLinkPattern.exec(output)?.[0] ?? "";
				for (const { path, name } of pageReads) {
					const status = pageStatus(pageLink, path);
					if (status !== "200")
						fail(`GET ${path} of ${pageLink}`, `answered ${status}`);
					pass(`GET ${name}  (200)`);
				}
			}
			if (check.thenPage === "gone") {
				instanceRunning = false;
				const status = pageStatus(pageLink);
				if (status !== "none")
					fail("the port free after --stop", `still answers ${status}`);
				pass("the port free after --stop");
			}
		}
	} finally {
		if (instanceRunning) runInProject([npx, "gbench", "--stop"]);
		rmSync(scratch, { recursive: true, force: true, maxRetries: 10 });
	}
}

/** The same checks as one sh script, run inside the Linux image with dist/npm mounted read-only at /packed. */
function linuxScript(tarballs: string[]): string {
	const fetchStatus = `node -e '${pageStatusScript}'`;
	const lines = [
		"set -u",
		...Object.entries(aloneHere).map(
			([name, value]) => `export ${name}=${value}`,
		),
		"export HOME=/tmp/home; mkdir -p $HOME /tmp/project; cd /tmp/project",
		`echo '${scratchPackageJson}' > package.json`,
		`npm install ${tarballs.map((tarball) => `/packed/${tarball}`).join(" ")} > /tmp/install.log 2>&1 || { echo "FAIL  npm install the tarballs"; cat /tmp/install.log; exit 1; }`,
		`echo "ok    npm install ${tarballs.join(" ")}"`,
		'link=""',
	];
	for (const check of gbenchChecks) {
		const line = lineOf(check);
		lines.push(
			// to a file, not a pipe: the instance the bare verb starts would hold a pipe open
			`npx gbench ${check.args.join(" ")} > /tmp/gbench-output.txt 2>&1; code=$?; out=$(cat /tmp/gbench-output.txt)`,
			`case " ${check.exits.join(" ")} " in *" $code "*) ;; *) echo "FAIL  ${line}"; echo "exit $code"; echo "$out"; exit 1;; esac`,
			`printf '%s\\n' "$out" | grep -Eq '${check.prints}' || { echo "FAIL  ${line}"; echo "$out"; exit 1; }`,
			`echo "ok    ${line}  (exit $code)"`,
		);
		if (check.thenPage === "page")
			lines.push(
				`link=$(printf '%s\\n' "$out" | grep -Eo '${pageLinkPattern.source}' | head -n 1)`,
				...pageReads.flatMap(({ path, name }) => [
					`status=$(${fetchStatus} "$link" ${path}); [ "$status" = 200 ] || { echo "FAIL  GET ${path} of $link"; echo "answered $status"; exit 1; }`,
					`echo "ok    GET ${name}  (200)"`,
				]),
			);
		if (check.thenPage === "gone")
			lines.push(
				`status=$(${fetchStatus} "$link"); [ "$status" = none ] || { echo "FAIL  the port free after --stop"; echo "still answers $status"; exit 1; }`,
				'echo "ok    the port free after --stop"',
			);
	}
	// installed -g by root, run by another user: the binary's mode must come from the tarball (v1-F1)
	const globalCheck =
		"root's npm install -g, then su node -c 'gbench --version'";
	lines.push(
		`npm install -g ${tarballs.map((tarball) => `/packed/${tarball}`).join(" ")} > /tmp/install-g.log 2>&1 || { echo "FAIL  npm install -g the tarballs"; cat /tmp/install-g.log; exit 1; }`,
		`out=$(su node -c "gbench --version" 2>&1); code=$?`,
		`[ "$code" = 0 ] && [ "$out" = "gbench ${version}" ] || { echo "FAIL  ${globalCheck}"; echo "exit $code"; echo "$out"; exit 1; }`,
		`echo "ok    ${globalCheck}  (exit 0)"`,
	);
	return `${lines.join("\n")}\n`;
}

function proveInLinuxContainer(): void {
	const target = targetFor("linux", "x64");
	if (!target) fail("the linux-x64 target", "not in targets.json");
	const tarballs = tarballsFor(target);
	const docker = Bun.which("docker");
	if (!docker) fail("docker on PATH", "not found");
	const scratch = mkdtempSync(join(tmpdir(), "gbench-prove-docker-"));
	try {
		writeFileSync(join(scratch, "prove.sh"), linuxScript(tarballs));
		console.log(`prove:npm --docker: linux-x64 in ${linuxImage}`);
		const run = Bun.spawnSync(
			[
				docker,
				"run",
				"--rm",
				"-v",
				`${packedFolder}:/packed:ro`,
				"-v",
				`${scratch}:/prove:ro`,
				linuxImage,
				"sh",
				"/prove/prove.sh",
			],
			{ stdout: "inherit", stderr: "inherit", windowsHide: true },
		);
		if (run.exitCode !== 0) process.exit(1);
	} finally {
		rmSync(scratch, { recursive: true, force: true, maxRetries: 10 });
	}
}

try {
	if (process.argv.includes("--docker")) proveInLinuxContainer();
	else proveOnThisMachine();
} catch (error) {
	if (!(error instanceof ProofFailed)) throw error;
	console.error(error.message);
	process.exit(1);
}
