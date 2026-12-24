// capture in an app project (app-project#1261 §5): a folder with no langgraph.json is an application that runs its
// graphs in its own process. Node gets the line that loads the hook at the app's start; Python gets the `.pth` written
// into its environment. Nothing in the app's own files is changed.
import {
	existsSync,
	mkdirSync,
	readFileSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { RECORD_ON_LINE } from "../lib/command-lines";
import { repairUnreadableFolder } from "../lib/owner-only-access";
import { PTH_FILE_NAME } from "./capture-plan";
import { isOkGiven, NOTHING_WRITTEN, whatCaptureDoes } from "./capture-text";
import { CAPTURE_DIR_KEY, NODE_OPTIONS_KEY } from "./env-file";
import { captureFolderOf, fileUrlOf, type PinnedHook } from "./hook-location";
import { composedNodeOptions, importFlagFor } from "./node-options";
import type { PythonEnvironment } from "./python-environment";

/** What the app path leans on: the verb's own services, narrowed. */
interface AppCaptureServices {
	variables: NodeJS.ProcessEnv;
	home?: string;
	/** Where this version's hook files are, written or not. */
	hookPaths: () => PinnedHook;
	installHook: () => PinnedHook;
	environmentOf: (folder: string) => PythonEnvironment | undefined;
	saysYes: (question: string) => Promise<boolean>;
}

const PYTHON_FILES = ["pyproject.toml", "requirements.txt", "setup.py"];

function languagesOf(folder: string) {
	const packageFile = join(folder, "package.json");
	const node = existsSync(packageFile);
	return {
		node,
		bun: node && /\bbun\b/.test(readFileSync(packageFile, "utf8")),
		python: PYTHON_FILES.some((file) => existsSync(join(folder, file))),
	};
}

/** An app folder whose project files are Python's alone. */
export function isPythonAppFolder(folder: string): boolean {
	const { node, python } = languagesOf(folder);
	return python && !node;
}

const quoted = {
	powershell: (value: string) => `'${value.replaceAll("'", "''")}'`,
	bash: (value: string) => `'${value.replaceAll("'", `'\\''`)}'`,
};

/** The variables, one line per shell, set before the app's own start command. */
function shellLines(variables: Array<[string, string]>): string[] {
	return [
		`  PowerShell: ${variables.map(([key, value]) => `$env:${key}=${quoted.powershell(value)}; `).join("")}<your app's start command>`,
		`  cmd:        ${variables.map(([key, value]) => `set "${key}=${value}" && `).join("")}<your app's start command>`,
		`  bash:       ${variables.map(([key, value]) => `${key}=${quoted.bash(value)} `).join("")}<your app's start command>`,
	];
}

function nodeLines(
	hook: PinnedHook,
	captureFolder: string,
	nodeOptionsNow: string,
): string[] {
	const flag = importFlagFor(fileUrlOf(hook.nodeFile));
	return [
		"node: start your app with the hook's variables set, one line per shell:",
		...shellLines([
			[
				NODE_OPTIONS_KEY,
				composedNodeOptions({ shell: nodeOptionsNow, hookFlag: flag }),
			],
			[CAPTURE_DIR_KEY, captureFolder],
		]),
		`  or, in a start command that takes node flags (node, tsx): add ${flag} and set ${CAPTURE_DIR_KEY}=${captureFolder}`,
	];
}

const commonLines = (captureFolder: string) => [
	`records: ${captureFolder}`,
	'name a graph in the bench: pass { metadata: { graph_id: "<name>" } } when you invoke it; unnamed runs show under app',
	"recording: calls are kept only while recording is on; calls before gbench record on are not kept",
];

const answerOf = (
	address: string,
	exit: VerbAnswer["exit"],
	lines: string[],
	data: unknown,
	next: string[],
): VerbAnswer => ({
	kind: "capture",
	address,
	text: lines.join("\n"),
	data,
	truncated: false,
	next,
	exit,
});

const pthLines = ({ pythonFolder }: PinnedHook) => [
	pythonFolder,
	"import graph_bench_capture",
];

/** `gbench capture [on|off]` in a folder with no langgraph.json. */
export async function appCaptureAnswer(
	request: {
		folder: string;
		address: string;
		mode?: "on" | "off";
		flags: Record<string, string | boolean>;
	},
	services: AppCaptureServices,
): Promise<VerbAnswer> {
	const captureFolder = captureFolderOf(request.folder, services.home);
	const languages = languagesOf(request.folder);
	const environment = languages.python
		? services.environmentOf(request.folder)
		: undefined;
	const pth = environment && join(environment.sitePackages, PTH_FILE_NAME);
	const project =
		"project: app (no langgraph.json): this folder's own graphs, captured in its process";
	const bun = languages.bun
		? [
				"bun: not supported yet; the hook loads in Node and Python processes only",
			]
		: [];
	if (request.mode === "off") {
		const wasWritten = pth !== undefined && existsSync(pth);
		if (wasWritten) unlinkSync(pth);
		return answerOf(
			request.address,
			EXIT.done,
			[
				"capture off (app):",
				...(wasWritten
					? [`  removed ${pth}`]
					: languages.python
						? ["  nothing was written for Python here"]
						: []),
				...(languages.node
					? [
							`  drop ${NODE_OPTIONS_KEY}'s --import of the hook and ${CAPTURE_DIR_KEY} from your app's start`,
						]
					: []),
			],
			{ on: false },
			["gbench doctor"],
		);
	}
	if (request.mode === "on" && services.variables.CI !== undefined)
		return answerOf(
			request.address,
			EXIT.refused,
			["capture on is refused when CI is set: capture is for development"],
			{ refused: "ci" },
			["gbench doctor"],
		);
	if (!languages.node && !languages.python)
		return answerOf(
			request.address,
			EXIT.refused,
			[
				"no langgraph.json, package.json or Python project file here: run gbench capture in your app's folder",
			],
			{ refused: "no app" },
			["gbench doctor"],
		);
	const isDry = request.flags["dry-run"] === true;
	if (pth && (request.mode === "on" || isDry)) {
		// the one file written outside the bench's home: shown first, and asked for, as for a server
		const told = [
			project,
			...whatCaptureDoes(
				captureFolder,
				Calls.captured.retentionDaysOf(captureFolder),
			),
			"",
			`writes ${pth}:`,
			...pthLines(services.hookPaths()).map((line) => `  ${line}`),
		];
		if (isDry)
			return answerOf(
				request.address,
				EXIT.done,
				[...told, "", "dry run, nothing written"],
				{ dryRun: true },
				["gbench capture on"],
			);
		const isAgreed =
			isOkGiven(request.flags) || (await services.saysYes("write this file?"));
		if (!isAgreed)
			return answerOf(
				request.address,
				EXIT.refused,
				[...told, "", NOTHING_WRITTEN],
				{ refused: "no yes" },
				["gbench capture on --dry-run"],
			);
	}
	const hook = services.installHook();
	const lines = [project, ...bun];
	if (request.mode === "on") {
		mkdirSync(captureFolder, { recursive: true });
		repairUnreadableFolder(captureFolder);
		if (pth) writeFileSync(pth, `${pthLines(hook).join("\n")}\n`);
	}
	if (languages.node)
		lines.push(
			...nodeLines(hook, captureFolder, services.variables.NODE_OPTIONS ?? ""),
		);
	if (languages.python)
		lines.push(
			pth
				? `python: ${request.mode === "on" ? "wrote" : "writes"} ${pth}; start your app with ${CAPTURE_DIR_KEY}=${captureFolder}`
				: "python: no virtual environment answered: create the app's venv, then run gbench capture on again",
		);
	lines.push(...commonLines(captureFolder));
	return answerOf(
		request.address,
		EXIT.done,
		lines,
		{ on: request.mode === "on", app: true, captureFolder },
		request.mode === "on" ? [RECORD_ON_LINE] : ["gbench capture on"],
	);
}
