import { describe, expect, test } from "bun:test";
import type { ProjectConfig } from "../project";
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
): ProjectConfig => ({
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
		expect(lines).toContain("langgraph dev --no-browser --port 2024");
	});
});
