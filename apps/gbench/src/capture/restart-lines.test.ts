import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LangGraphJson } from "../project";
import { restartLines } from "./restart-lines";

const sources = {
	hook: {
		nodeFile: "C:/home/.graph-bench/capture/0.1.9/node/capture.mjs",
		pythonFolder: "C:/home/py",
	},
	captureFolder: "C:/home/.graph-bench/projects/abc/capture",
};
const configOf = (
	language: "js" | "python",
	folder: string,
): LangGraphJson => ({
	configFile: `${folder}/langgraph.json`,
	folder,
	language,
	graphs: [],
});

describe("capture on: the restart, one line per shell", () => {
	test("a Node server gets NODE_OPTIONS and the capture folder in PowerShell, cmd and bash, then its start command", () => {
		const [, powershell, cmd, bash] = restartLines(
			configOf("js", "C:/app"),
			sources,
		);
		expect(powershell).toContain(`$env:NODE_OPTIONS='--import "file:///`);
		expect(powershell).toContain(
			`$env:GBENCH_CAPTURE_DIR='C:/home/.graph-bench/projects/abc/capture'; npx @langchain/langgraph-cli dev`,
		);
		expect(cmd).toContain(`set "NODE_OPTIONS=--import "file:///`);
		expect(cmd).toContain(
			`set "GBENCH_CAPTURE_DIR=C:/home/.graph-bench/projects/abc/capture" && npx @langchain/langgraph-cli dev`,
		);
		expect(bash).toContain(`NODE_OPTIONS='--import "file:///`);
		expect(bash).toContain(
			`GBENCH_CAPTURE_DIR='C:/home/.graph-bench/projects/abc/capture' npx @langchain/langgraph-cli dev`,
		);
	});

	test("a Python server needs only the capture folder: its .pth loads the hook", () => {
		const lines = restartLines(
			configOf("python", "C:/no-such-py-app"),
			sources,
		).join("\n");
		expect(lines).not.toContain("NODE_OPTIONS");
		expect(lines).toContain("GBENCH_CAPTURE_DIR");
		expect(lines).toContain(
			"langgraph dev --no-browser --no-reload --host 127.0.0.1 --port 2024",
		);
	});

	test("T125: a Python server's restart names --config <full path>, quoted per shell, so a Windows server tells its folder", () => {
		const [, powershell, cmd, bash] = restartLines(
			configOf("python", "C:/py app"),
			sources,
		);
		expect(powershell).toEndWith(" --config 'C:/py app/langgraph.json'");
		expect(cmd).toEndWith(' --config "C:/py app/langgraph.json"');
		expect(bash).toEndWith(" --config 'C:/py app/langgraph.json'");
		// a Node server tells its folder by itself: no --config
		const [, js] = restartLines(configOf("js", "C:/app"), sources);
		expect(js).not.toContain("--config");
	});

	test("NODE_OPTIONS keeps the project's own flags, from its env file and from the shell, in every shell's line", () => {
		const folder = mkdtempSync(join(tmpdir(), "gbench-restart-"));
		writeFileSync(
			join(folder, ".env"),
			'NODE_OPTIONS="--import=../../apps/api/dev/text-import.mjs --import file:///C:/home/.graph-bench/capture/0.1.9/node/capture.mjs"\n',
		);
		const [, powershell, cmd, bash] = restartLines(
			configOf("js", folder),
			sources,
			{ nodeOptionsNow: "--max-old-space-size=4096" },
		);
		for (const line of [powershell, cmd, bash]) {
			expect(line).toContain("--import=../../apps/api/dev/text-import.mjs");
			expect(line).toContain("--max-old-space-size=4096");
			expect(line).toContain(
				'--import "file:///C:/home/.graph-bench/capture/0.1.9/node/capture.mjs"',
			);
			// our flag once, never twice
			expect(line?.split("capture.mjs").length).toBe(2);
		}
	});

	test("a port still held by an earlier server is named first, by pid and command, and nothing is stopped", () => {
		const lines = restartLines(configOf("js", "C:/app"), sources, {
			holders: [{ port: 2024, pid: 15376, command: "langgraphjs dev …" }],
		});
		expect(lines[0]).toBe(
			"  stop pid 15376 (langgraphjs dev …) first; it holds :2024",
		);
	});
});
