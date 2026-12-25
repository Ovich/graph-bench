// capture-hook#D12, D29: doctor's capture state from fixture status lines in a capture folder.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	captureDirElsewhereOf,
	captureStateOf,
	captureStateText,
} from "./capture-state";

const PROJECT = join(tmpdir(), "a project");
const ASSISTANT = "assistant-1";

const line = (fields: Record<string, unknown>) =>
	JSON.stringify({ t: 1, ...fields });

function captureFolderWith(files: Record<number, string[]>): string {
	const folder = mkdtempSync(join(tmpdir(), "gbench-state-"));
	for (const [pid, lines] of Object.entries(files))
		writeFileSync(join(folder, `${pid}.jsonl`), `${lines.join("\n")}\n`);
	return folder;
}

const loaded = (pid: number, cwd = PROJECT) =>
	line({ pid, type: "status", phase: "load", cwd });
const everyoneAlive = () => true;
const stateOf = (
	folder: string,
	isAlive: (pid: number) => boolean = everyoneAlive,
) => captureStateOf(folder, PROJECT, [ASSISTANT], isAlive);

test("a call record carrying one of the server's assistant ids is active", () => {
	const folder = captureFolderWith({
		10: [
			loaded(10),
			line({ pid: 10, type: "start", id: "10-1", assistant_id: ASSISTANT }),
			line({ pid: 10, type: "request_body", id: "10-1", b64: "e30=" }),
		],
	});
	expect(stateOf(folder)).toEqual({ kind: "active" });
	expect(captureStateText({ kind: "active" })).toBe("capture active");
});

test("a load and no call yet is loaded; a call of another graph does not make it active", () => {
	const only = captureFolderWith({ 11: [loaded(11)] });
	expect(stateOf(only)).toEqual({ kind: "loaded" });
	const other = captureFolderWith({
		12: [
			loaded(12),
			line({
				pid: 12,
				type: "start",
				id: "12-1",
				assistant_id: "someone-else",
			}),
		],
	});
	expect(stateOf(other)).toEqual({ kind: "loaded" });
});

test("a bypass line says why, and still shows beside a call that was captured (US7)", () => {
	const bypass = line({
		pid: 13,
		type: "status",
		phase: "bypass",
		reason: "model call through node:http",
	});
	expect(stateOf(captureFolderWith({ 13: [loaded(13), bypass] }))).toEqual({
		kind: "bypass",
		reason: "model call through node:http",
	});
	expect(
		stateOf(
			captureFolderWith({
				14: [
					loaded(14),
					bypass,
					line({ pid: 14, type: "start", id: "14-1", assistant_id: ASSISTANT }),
				],
			}),
		),
	).toEqual({ kind: "active", bypass: "model call through node:http" });
	expect(
		captureStateText({
			kind: "active",
			bypass: "model call through node:http",
		}),
	).toBe("capture active; bypass: model call through node:http");
});

test("no capture folder, a process of another folder, one that exited or died, or a load that installed nothing: off", () => {
	expect(stateOf(join(tmpdir(), "gbench-no-such-folder"))).toEqual({
		kind: "off",
	});
	expect(
		stateOf(
			captureFolderWith({ 15: [loaded(15, join(tmpdir(), "elsewhere"))] }),
		),
	).toEqual({ kind: "off" });
	const exited = captureFolderWith({
		16: [
			loaded(16),
			line({ pid: 16, type: "status", phase: "exit", calls: 0 }),
		],
	});
	expect(stateOf(exited)).toEqual({ kind: "off" });
	const died = captureFolderWith({ 17: [loaded(17)] });
	expect(stateOf(died, () => false)).toEqual({ kind: "off" });
	const inactive = captureFolderWith({
		18: [
			line({
				pid: 18,
				type: "status",
				phase: "load",
				cwd: PROJECT,
				inactive: "CI",
			}),
		],
	});
	expect(stateOf(inactive)).toEqual({ kind: "off" });
});

test("the Python hook spaces its JSON after colons and commas: its lines are read the same", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-state-"));
	writeFileSync(
		join(folder, "22.jsonl"),
		[
			`{"t": 1, "pid": 22, "type": "status", "phase": "load", "cwd": ${JSON.stringify(PROJECT)}}`,
			`{"t": 2, "pid": 22, "type": "start", "id": "22-1", "assistant_id": "${ASSISTANT}"}`,
		].join("\n"),
	);
	expect(stateOf(folder)).toEqual({ kind: "active" });
});

test("a last line cut short by a dead process does not break the read", () => {
	const folder = captureFolderWith({ 19: [loaded(19)] });
	writeFileSync(
		join(folder, "19.jsonl"),
		`${loaded(19)}\n{"t":1,"type":"status","pha`,
	);
	expect(stateOf(folder)).toEqual({ kind: "loaded" });
});

test("another process's call in a file of this folder counts with its own pid", () => {
	const folder = captureFolderWith({
		20: [loaded(20)],
		21: [
			loaded(21),
			line({ pid: 21, type: "start", id: "21-1", assistant_id: ASSISTANT }),
		],
	});
	expect(stateOf(folder)).toEqual({ kind: "active" });
});

test("store-capture §5: a hook idle for want of hook.json says so beside its state, until it reads one again", () => {
	const idle = line({
		pid: 20,
		type: "status",
		phase: "store_idle",
		reason: "no hook.json in /c",
	});
	const folder = captureFolderWith({ 20: [loaded(20), idle] });
	expect(stateOf(folder)).toEqual({
		kind: "loaded",
		storeIdle: "no hook.json in /c",
	});
	expect(captureStateText(stateOf(folder))).toBe(
		"capture on · no graph call since it started; store capture idle: no hook.json in /c",
	);
	const ready = line({ pid: 21, type: "status", phase: "store_ready" });
	const again = captureFolderWith({ 21: [loaded(21), idle, ready] });
	expect(stateOf(again)).toEqual({ kind: "loaded" });
	// V1-25: judged by the file, not only the hook's last word: once hook.json is back, it is not said idle
	writeFileSync(join(folder, "hook.json"), "{}");
	expect(stateOf(folder)).toEqual({ kind: "loaded" });
});

test("a live hook started in this checkout that writes into another checkout's capture folder: that folder named, and its own", () => {
	const projects = mkdtempSync(join(tmpdir(), "gbench-projects-"));
	const [own, other] = ["own", "other"].map((name) => {
		const folder = join(projects, name, "capture");
		mkdirSync(folder, { recursive: true });
		return folder;
	}) as [string, string];
	writeFileSync(
		join(other, "30.jsonl"),
		`${loaded(30, join(tmpdir(), "elsewhere"))}\n`,
	);
	expect(captureDirElsewhereOf(own, PROJECT, everyoneAlive)).toBeUndefined();
	writeFileSync(join(other, "31.jsonl"), `${loaded(31)}\n`);
	const elsewhere = captureDirElsewhereOf(own, PROJECT, everyoneAlive);
	expect(elsewhere).toEqual({ captureDir: other, ownDir: own });
	expect(captureDirElsewhereOf(own, PROJECT, () => false)).toBeUndefined();
	expect(
		captureStateText({ kind: "off", ...(elsewhere ? { elsewhere } : {}) }),
	).toBe(
		`capture off; GBENCH_CAPTURE_DIR is ${other}, not the project's ${own}: start the server with GBENCH_CAPTURE_DIR=${own}`,
	);
});

test("SH3-13: a hook loaded with no call in its process says only what is true, whatever runs were recorded before it", () => {
	expect(captureStateText({ kind: "loaded" })).toBe(
		"capture on · no graph call since it started",
	);
});
