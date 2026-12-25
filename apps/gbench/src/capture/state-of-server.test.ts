// capture-hook#D29: doctor reads capture only for a server serving a graph of this folder's langgraph.json.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Project } from "../project";
import { captureFolderOf } from "./hook-location";
import { Capture, captureStateText } from "./index";

test("a foreign server reads off whatever the folder's hooks wrote; the folder's own server reads its state", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-state-home-"));
	const project = realpathSync(
		mkdtempSync(join(tmpdir(), "gbench-state-project-")),
	);
	const folder = captureFolderOf(project, home);
	mkdirSync(folder, { recursive: true });
	writeFileSync(
		join(folder, `${process.pid}.jsonl`),
		`${JSON.stringify({ t: 1, pid: process.pid, type: "status", phase: "load", cwd: project })}\n`,
	);
	const declared = {
		configFile: join(project, "langgraph.json"),
		folder: project,
		language: "js" as const,
		graphs: [
			{
				id: "agent",
				file: "agent.ts",
				exportName: "graph",
				language: "js" as const,
			},
		],
	};
	const own = [{ graph_id: "agent", assistant_id: "a-1" }];
	const foreign = [{ graph_id: "application", assistant_id: "a-2" }];
	expect(Capture.stateOf(project, declared, own, home)).toEqual({
		kind: "loaded",
	});
	expect(Capture.stateOf(project, declared, foreign, home)).toEqual({
		kind: "off",
	});
	expect(Capture.stateOf(project, declared, [], home)).toEqual({ kind: "off" });
});

test("before a server's first graph call: on when its env file names the capture, off when it does not", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-state-home-"));
	const project = realpathSync(
		mkdtempSync(join(tmpdir(), "gbench-state-project-")),
	);
	const declared = {
		configFile: join(project, "langgraph.json"),
		folder: project,
		language: "js" as const,
		graphs: [
			{
				id: "agent",
				file: "agent.ts",
				exportName: "graph",
				language: "js" as const,
			},
		],
	};
	const own = [{ graph_id: "agent", assistant_id: "a-1" }];
	// no capture file yet: the hook makes it at the first graph call
	expect(Capture.stateOf(project, declared, own, home)).toEqual({
		kind: "off",
	});
	writeFileSync(
		join(project, ".env"),
		`NODE_OPTIONS=--import "file:///home/capture/0.1.8/node/capture.mjs"\nGBENCH_CAPTURE_DIR=${captureFolderOf(project, home)}\n`,
	);
	// V3-2c: a hook of a build before load marks: whether the server loaded it can't be told, seen or not
	for (const loadMark of [null, undefined])
		expect(
			captureStateText(Capture.stateOf(project, declared, own, home, loadMark)),
		).toBe(
			"capture can't tell: a hook from an older build: restart the server",
		);
	// its process left this build's load mark: on, before its first call
	expect(
		Capture.stateOf(project, declared, own, home, "0.0.2-0123456789ab"),
	).toEqual({ kind: "loaded" });
	expect(
		captureStateText(
			Capture.stateOf(project, declared, own, home, "0.0.2-0123456789ab"),
		),
	).toBe("capture on · no graph call since it started");
});

/** A project whose env file names the capture, on a hook of a build that marks its loads (`<version>-<digest>`). */
function namedProject(language: "js" | "python") {
	const home = mkdtempSync(join(tmpdir(), "gbench-state-home-"));
	const project = realpathSync(
		mkdtempSync(join(tmpdir(), "gbench-state-project-")),
	);
	const hookFolder = join(home, "capture", "0.0.2-0123456789ab");
	const dir = `GBENCH_CAPTURE_DIR=${captureFolderOf(project, home)}\n`;
	if (language === "js")
		writeFileSync(
			join(project, ".env"),
			`NODE_OPTIONS=--import "file:///${join(hookFolder, "node", "capture.mjs").replaceAll("\\", "/")}"\n${dir}`,
		);
	else {
		writeFileSync(join(project, ".env"), dir);
		const sitePackages = join(project, ".venv", "Lib", "site-packages");
		mkdirSync(sitePackages, { recursive: true });
		mkdirSync(join(project, ".venv", "Scripts"));
		writeFileSync(join(project, ".venv", "pyvenv.cfg"), "");
		writeFileSync(
			join(sitePackages, "graph_bench_capture.pth"),
			`${join(hookFolder, "python")}\nimport graph_bench_capture\n`,
		);
	}
	const declared = {
		configFile: join(project, "langgraph.json"),
		folder: project,
		language,
		graphs: [{ id: "agent", file: "agent.ts", exportName: "graph", language }],
	};
	const own = [{ graph_id: "agent", assistant_id: "a-1" }];
	const textOf = (loadMark: string | null | undefined) =>
		captureStateText(Capture.stateOf(project, declared, own, home, loadMark));
	return { textOf };
}

test("V3-2c: a JS server on this build's hook that left no load mark never loaded it; one not seen can't be told", () => {
	const { textOf } = namedProject("js");
	expect(textOf(null)).toBe(
		"capture set, but this server never loaded the hook: restart it with the hook's variables set",
	);
	expect(textOf(undefined)).toBe(
		"capture can't tell: this server's process can't be seen",
	);
	expect(textOf("0.0.2-0123456789ab")).toBe(
		"capture on · no graph call since it started",
	);
});

test("V3-2c: a Python server with no load mark yet can't be told (its hook marks at the first call when the env file sets the folder)", () => {
	const { textOf } = namedProject("python");
	expect(textOf(null)).toBe(
		"capture can't tell: no graph call since it started, and this server may not have loaded the hook: restart it with the hook's variables set",
	);
	expect(textOf(undefined)).toBe(
		"capture can't tell: this server's process can't be seen",
	);
	expect(textOf("0.0.2-0123456789ab")).toBe(
		"capture on · no graph call since it started",
	);
});

test("V3-2c: hooksOfServers tells a server's process seen with no load mark (null) from one not seen (absent)", () => {
	const saved = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-state-home-"));
	try {
		const probe = {
			listeningPid: (port: number) => (port === 4001 ? process.pid : null),
			parents: () => new Map<number, number>(),
			commandLines: () => new Map<number, string>(),
		};
		const seen = "http://127.0.0.1:4001";
		const unseen = "http://127.0.0.1:4002";
		expect(Capture.hooksOfServers([seen, unseen], probe)).toEqual(
			new Map([[seen, null]]),
		);
		const loaded = join(
			process.env.GBENCH_HOME,
			"capture",
			"0.0.2-0123456789ab",
			"loaded",
		);
		mkdirSync(loaded, { recursive: true });
		writeFileSync(join(loaded, String(process.pid)), "");
		expect(Capture.hooksOfServers([seen, unseen], probe)).toEqual(
			new Map([[seen, "0.0.2-0123456789ab"]]),
		);
	} finally {
		if (saved === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = saved;
	}
});

test("V3-9: a server whose live process runs a 0.2.x hook (no version in its load line) is named with its one restart line", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-state-home-"));
	const project = realpathSync(
		mkdtempSync(join(tmpdir(), "gbench-state-project-")),
	);
	// the env file names a hook folder keyed by version alone, as 0.2.x wrote it
	writeFileSync(
		join(project, ".env"),
		`NODE_OPTIONS=--import "file:///home/capture/0.2.2/node/capture.mjs"\nGBENCH_CAPTURE_DIR=${captureFolderOf(project, home)}\n`,
	);
	const folder = captureFolderOf(project, home);
	mkdirSync(folder, { recursive: true });
	const line = (fields: object) =>
		`${JSON.stringify({ t: 1, pid: process.pid, ...fields })}\n`;
	writeFileSync(
		join(folder, `${process.pid}.jsonl`),
		line({
			type: "status",
			phase: "load",
			runtime: "node v24.0.0",
			cwd: project,
			dispatcher: true,
		}) + line({ type: "start", id: "c1", assistant_id: "a-1" }),
	);
	const declared = {
		configFile: join(project, "langgraph.json"),
		folder: project,
		language: "js" as const,
		graphs: [
			{
				id: "agent",
				file: "agent.ts",
				exportName: "graph",
				language: "js" as const,
			},
		],
	};
	const own = [{ graph_id: "agent", assistant_id: "a-1" }];
	const restart = Capture.servedRecordedLine(
		"js",
		Project.startCommand(declared, project, 35932),
	);
	expect(
		captureStateText(
			Capture.stateOf(
				project,
				declared,
				own,
				home,
				undefined,
				"http://localhost:35932",
			),
		),
	).toBe(
		`capture active; a hook from an older build: restart the server: ${restart}`,
	);
	expect(restart.match(/gbench record/g)?.length ?? 0).toBeLessThanOrEqual(1);
});
