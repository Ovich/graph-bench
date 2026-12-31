// `gbench capture` at its seam (capture-hook#D10, D20, D21, D25, D31): the verb's answers and the files it leaves.
import { beforeEach, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { lineKindOf } from "../lib/command-lines";
import { Versions } from "../versions";
import { Capture, type CaptureServices } from "./index";
import type { PythonEnvironment } from "./reading/named-hook";

let home: string;
let project: string;
let installed: number;

const HOOK_FOLDER = () => join(home, ".graph-bench", "capture", "9.9.9");
const hookPaths = () => ({
	nodeFile: join(HOOK_FOLDER(), "node", "capture.mjs"),
	pythonFolder: join(HOOK_FOLDER(), "python"),
});

function servicesWith(over: Partial<CaptureServices> = {}): CaptureServices {
	return {
		variables: {},
		home,
		hookPaths,
		environmentOf: () => undefined,
		saysYes: async () => false,
		installHook: () => {
			installed++;
			return hookPaths();
		},
		selfTest: async () => ({
			kind: "held",
			record: '{"type":"start","request_headers":{"x-api-key":"[redacted]"}}',
		}),
		...over,
	};
}

const ask = (
	args: string[],
	flags: Record<string, string | boolean> = {},
	services = servicesWith(),
) =>
	Capture.answer(
		{ folder: project, address: "gbench://p", args, flags },
		services,
	);

function makeProject(language: "js" | "python", env?: unknown) {
	project = mkdtempSync(join(tmpdir(), "gbench capture project "));
	writeFileSync(
		join(project, "langgraph.json"),
		JSON.stringify({
			...(language === "js" ? { node_version: "22" } : { dependencies: ["."] }),
			graphs: { agent: language === "js" ? "./g.ts:graph" : "./g.py:graph" },
			...(env === undefined ? {} : { env }),
		}),
	);
}

beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "gbench capture home "));
	installed = 0;
});

test("status: off until on, naming the records folder", async () => {
	makeProject("js");
	const status = await ask([]);
	expect(status.exit).toBe(EXIT.done);
	expect(status.text).toContain("capture: off");
	expect(status.text).toContain(join(home, ".graph-bench", "projects"));
	expect(status.next).toContain("gbench capture on");
});

test("on --ok for a Node server writes NODE_OPTIONS and the capture folder; off restores the file exactly", async () => {
	makeProject("js");
	const envFile = join(project, ".env");
	const original =
		"NODE_OPTIONS=--import=../../apps/api/dev/text-import.mjs\nOTHER=1\n";
	writeFileSync(envFile, original);
	const on = await ask(["on"], { ok: "yes" });
	expect(on.exit).toBe(EXIT.done);
	expect(installed).toBe(1);
	const written = readFileSync(envFile, "utf8");
	expect(written.match(/NODE_OPTIONS=/g)).toHaveLength(1);
	expect(written).toContain(
		`--import=../../apps/api/dev/text-import.mjs --import "file:///`,
	);
	expect(written).toContain("GBENCH_CAPTURE_DIR=");
	expect(on.text).toContain(envFile);
	expect((await ask([])).text).toContain("capture: on");
	const off = await ask(["off"]);
	expect(off.exit).toBe(EXIT.done);
	expect(readFileSync(envFile, "utf8")).toBe(original);
	expect((await ask([])).text).toContain("capture: off");
});

test("on without a yes writes nothing and says how to answer", async () => {
	makeProject("js");
	const refused = await ask(["on"]);
	expect(refused.exit).toBe(EXIT.refused);
	expect(refused.text).toContain("NODE_OPTIONS=--import");
	expect(refused.text).toContain("what capture does:");
	// an agent passes --ok only with the human's words: the line is the person's ask, never a next: (V1-44)
	expect(refused.next).toEqual(["gbench capture on --ok '<their words>'"]);
	expect(lineKindOf(refused.next[0] ?? "").kind).toBe("ask");
	expect(existsSync(join(project, ".env"))).toBe(false);
	const yes = await ask(
		["on"],
		{},
		servicesWith({ saysYes: async () => true }),
	);
	expect(yes.exit).toBe(EXIT.done);
	expect(existsSync(join(project, ".env"))).toBe(true);
});

test("CI set: on is refused and nothing is written", async () => {
	makeProject("js");
	const refused = await ask(
		["on"],
		{ ok: "yes" },
		servicesWith({ variables: { CI: "true" } }),
	);
	expect(refused.exit).toBe(EXIT.refused);
	expect(refused.text).toContain("CI");
	expect(existsSync(join(project, ".env"))).toBe(false);
	expect(installed).toBe(0);
});

test("the env file named by langgraph.json is the one written, a path with spaces quoted", async () => {
	makeProject("js", "./config/server env");
	mkdirSync(join(project, "config"));
	await ask(["on"], { ok: "yes" });
	const file = join(project, "config", "server env");
	expect(readFileSync(file, "utf8")).toContain(`--import "file:///`);
	expect(readFileSync(file, "utf8")).toContain("gbench capture home ");
});

test("env given as an object in langgraph.json: nothing written, the lines to add are printed", async () => {
	makeProject("js", { FOO: "1" });
	const answer = await ask(["on"], { ok: "yes" });
	expect(answer.exit).toBe(EXIT.done);
	expect(answer.text).toContain("writes nothing");
	expect(answer.text).toContain("NODE_OPTIONS: --import");
	expect(existsSync(join(project, ".env"))).toBe(false);
});

function makeEnvironment(): PythonEnvironment {
	const sitePackages = join(project, ".venv", "Lib", "site-packages");
	mkdirSync(sitePackages, { recursive: true });
	return { sitePackages, python: "python", foundBy: ".venv" };
}

test("a Python server: the .pth in its environment and the folder line in the env file, both gone after off", async () => {
	makeProject("python");
	const environment = makeEnvironment();
	const services = servicesWith({ environmentOf: () => environment });
	const on = await ask(["on"], { ok: "yes" }, services);
	expect(on.exit).toBe(EXIT.done);
	const pth = join(environment.sitePackages, "graph_bench_capture.pth");
	expect(readFileSync(pth, "utf8")).toBe(
		`${hookPaths().pythonFolder}\nimport graph_bench_capture\n`,
	);
	expect(readFileSync(join(project, ".env"), "utf8")).toContain(
		"GBENCH_CAPTURE_DIR=",
	);
	expect(readFileSync(join(project, ".env"), "utf8")).not.toContain(
		"NODE_OPTIONS",
	);
	expect(on.text).toContain("found by .venv");
	await ask(["off"], {}, services);
	expect(existsSync(pth)).toBe(false);
	// the env file `on` made, `off` emptied: it goes
	expect(existsSync(join(project, ".env"))).toBe(false);
});

test("a Python server with no environment: nothing written, the .pth path and line printed", async () => {
	makeProject("python");
	const answer = await ask(["on"], { ok: "yes" });
	expect(answer.exit).toBe(EXIT.done);
	expect(answer.text).toContain("writes nothing");
	expect(answer.text).toContain("graph_bench_capture.pth");
	expect(answer.text).toContain("import graph_bench_capture");
	expect(existsSync(join(project, ".env"))).toBe(false);
});

test("--dry-run prints what on would write and the record with the key redacted, and writes nothing", async () => {
	makeProject("js");
	const dry = await ask(["on"], { "dry-run": true });
	expect(dry.exit).toBe(EXIT.done);
	expect(dry.text).toContain("NODE_OPTIONS=--import");
	expect(dry.text).toContain('"x-api-key":"[redacted]"');
	expect(dry.text).toContain("key redacted: yes");
	expect(dry.text).not.toContain("sk-ant");
	expect(existsSync(join(project, ".env"))).toBe(false);
	// the self test runs the hook, so its files are written in the bench's home, nothing in the project
	expect(installed).toBe(1);
	const bare = await ask([], { "dry-run": true });
	expect(bare.text).toContain("dry run, nothing written");
});

test("--dry-run says so when the hook's own redaction leaked or could not run", async () => {
	makeProject("js");
	const leaked = await ask(
		["on"],
		{ "dry-run": true },
		servicesWith({ selfTest: async () => ({ kind: "leaked", record: "{}" }) }),
	);
	expect(leaked.text).toContain("key redacted: NO");
	const notRun = await ask(
		["on"],
		{ "dry-run": true },
		servicesWith({
			selfTest: async () => ({ kind: "not-run", why: "node not found" }),
		}),
	);
	expect(notRun.text).toContain("not tested (node not found)");
});

test("how long captures stay is gbench.json's capture.\"keep days\", else what an earlier bench's flag wrote; the flag says where it goes now", async () => {
	makeProject("js");
	const first = await ask([]);
	expect(first.text).toContain("retention: 7 days");
	const folder = (first.data as { captureFolder: string }).captureFolder;
	mkdirSync(folder, { recursive: true });
	writeFileSync(join(folder, "retention-days"), "3\n");
	expect((await ask([])).text).toContain("retention: 3 days");
	const file = join(project, "gbench.json");
	const says = (days: unknown) =>
		writeFileSync(file, JSON.stringify({ capture: { "keep days": days } }));
	says(14);
	Versions.writeHookSettings(folder, [project]);
	expect((await ask([])).text).toContain("retention: 14 days");
	// the setting taken out: nothing of it stays
	rmSync(file);
	Versions.writeHookSettings(folder, [project]);
	expect((await ask([])).text).toContain("retention: 3 days");
	const typed = await ask([], { retention: "5" });
	expect(typed.exit).toBe(EXIT.refused);
	expect(typed.text).toContain('"keep days"');
	expect(typed.text).toContain("gbench.json");
});

test("no langgraph.json: an app folder gets the hook's start line, any other folder is refused; a word other than on or off is refused", async () => {
	project = mkdtempSync(join(tmpdir(), "gbench capture empty "));
	writeFileSync(join(project, ".git"), "");
	expect((await ask(["on"])).exit).toBe(EXIT.refused);
	writeFileSync(join(project, "package.json"), "{}");
	const app = await ask(["on"]);
	expect(app.exit).toBe(EXIT.done);
	expect(app.text).toContain("project: app");
	expect(app.text).toMatch(/NODE_OPTIONS=.*--import .*capture\.mjs/);
	makeProject("js");
	expect((await ask(["maybe"])).exit).toBe(EXIT.refused);
});

test("a Python app: what is written in its environment is shown and asked for first; off says what it removed, or that there was nothing", async () => {
	project = mkdtempSync(join(tmpdir(), "gbench capture app "));
	writeFileSync(join(project, "pyproject.toml"), "");
	const sitePackages = join(project, ".venv", "site-packages");
	mkdirSync(sitePackages, { recursive: true });
	const pth = join(sitePackages, "graph_bench_capture.pth");
	const asked: string[] = [];
	const services = (isAgreed: boolean) =>
		servicesWith({
			environmentOf: () => ({ sitePackages }) as PythonEnvironment,
			saysYes: async (question) => {
				asked.push(question);
				return isAgreed;
			},
		});
	const refused = await ask(["on"], {}, services(false));
	expect(refused.exit).toBe(EXIT.refused);
	expect(refused.text).toContain("what capture does:");
	expect(refused.text).toContain(`writes ${pth}:`);
	expect(refused.text).toContain("nothing written: no yes");
	expect(asked).toEqual(["write this file?"]);
	expect(existsSync(pth)).toBe(false);
	const dry = await ask(["on"], { "dry-run": true }, services(true));
	expect(dry.text).toContain("dry run, nothing written");
	expect(existsSync(pth)).toBe(false);
	expect((await ask(["off"], {}, services(true))).text).toContain(
		"nothing was written for Python here",
	);
	const on = await ask(["on"], { ok: "yes" }, services(false));
	expect(on.text).toContain(`python: wrote ${pth}`);
	expect(readFileSync(pth, "utf8")).toContain("import graph_bench_capture");
	expect((await ask(["off"], {}, services(true))).text).toContain(
		`removed ${pth}`,
	);
	expect(existsSync(pth)).toBe(false);
});

test("on makes the capture folder itself, and off removes an env file on left empty but keeps one that held other lines", async () => {
	makeProject("js");
	const on = await ask(["on"], { ok: "yes" });
	const folder = join(home, ".graph-bench", "projects");
	expect(existsSync(folder)).toBe(true);
	expect(existsSync(join(project, ".env"))).toBe(true);
	expect(on.exit).toBe(EXIT.done);
	await ask(["off"]);
	expect(existsSync(join(project, ".env"))).toBe(false);
	writeFileSync(join(project, ".env"), "KEEP=1\n");
	await ask(["on"], { ok: "yes" });
	await ask(["off"]);
	expect(readFileSync(join(project, ".env"), "utf8")).toBe("KEEP=1\n");
	writeFileSync(join(project, ".env"), "");
	await ask(["off"]);
	expect(existsSync(join(project, ".env"))).toBe(true);
});
