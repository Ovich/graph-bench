// A capture writer is named the attached server when it is the process listening on the server's port, or in its tree;
// any other is named by its command line, never guessed at. The system probe is replaced by a fake process table.
import { expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	captureWriterIsGone,
	hookedPidsIn,
	livePidsIn,
	type ProcessProbe,
	shortCommand,
	writersOf,
	writerWords,
} from "./capture-writers";

// A CLI (100) starts a watcher (200), which starts the server (300) listening on 2024; 900 is another program of the
// project the hook reached through NODE_OPTIONS (the field project's case: a `tsx watch` API dev server).
const TSX_WATCH =
	'"C:\\Program Files\\nodejs\\node.exe" C:\\app\\node_modules\\tsx\\dist\\cli.mjs watch --import file:///C:/app/capture.mjs src/server.ts';
const probe: ProcessProbe = {
	commandLines: (pids) =>
		new Map(pids.filter((pid) => pid === 900).map((pid) => [pid, TSX_WATCH])),
	listeningPid: (port) => (port === 2024 ? 300 : null),
	parents: () =>
		new Map([
			[100, 1],
			[200, 100],
			[300, 200],
			[900, 1],
		]),
};

test("the listening server and its whole tree are the attached server; another writer is named by its command", () => {
	const writers = writersOf(
		[100, 200, 300, 900],
		["http://127.0.0.1:2024"],
		probe,
	);
	expect(writers.map(writerWords)).toEqual([
		"pid 100: the attached server at http://127.0.0.1:2024",
		"pid 200: the attached server at http://127.0.0.1:2024",
		"pid 300: the attached server at http://127.0.0.1:2024",
		"pid 900: tsx watch server.ts (not the attached server)",
	]);
});

test("a server off this machine is never matched, and no process table is read without a local listener", () => {
	let tableRead = false;
	const writers = writersOf([300], ["https://agents.example.com"], {
		commandLines: () => new Map(),
		listeningPid: () => 300,
		parents: () => {
			tableRead = true;
			return new Map();
		},
	});
	expect(writers).toEqual([{ pid: 300, server: null, command: null }]);
	expect(writers.map(writerWords)).toEqual([
		"pid 300: not the attached server",
	]);
	expect(tableRead).toBe(false);
});

test("only live pids with a capture file are writers", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-writers-"));
	mkdirSync(folder, { recursive: true });
	for (const name of ["11.jsonl", "22.jsonl", "notes.txt", "x.jsonl"])
		writeFileSync(join(folder, name), "");
	expect(livePidsIn(folder, (pid) => pid === 22)).toEqual([22]);
	expect(livePidsIn(join(folder, "missing"))).toEqual([]);
});

test("a command line reads as its program and first words: interpreter, options and their values left out", () => {
	expect(shortCommand(TSX_WATCH)).toBe("tsx watch server.ts");
	expect(
		shortCommand(
			"node /home/a/proj/node_modules/@langchain/langgraph-cli/dist/cli.js dev --port 2024 --no-browser extra",
		),
	).toBe("@langchain/langgraph-cli dev extra");
	expect(shortCommand("python -m uvicorn app:main --reload")).toBe(
		"python uvicorn app:main",
	);
	expect(shortCommand("bun test src/x.test.ts")).toBe("bun test x.test.ts");
	expect(shortCommand("")).toBe("");
});

test("V1-24: a pid reused by a program started after its hook's file began is no capture writer", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-writers-"));
	const own = process.pid;
	writeFileSync(
		join(folder, `${own}.jsonl`),
		`{"t":${Date.now()},"type":"status"}\n`,
	);
	const startedAt = (at: number) => () => new Map([[own, at]]);
	const table = { ...probe, startedAt: startedAt(Date.now() - 60_000) };
	expect(hookedPidsIn(folder, table)).toEqual([own]);
	const reused = { ...probe, startedAt: startedAt(Date.now() + 60_000) };
	expect(hookedPidsIn(folder, reused)).toEqual([]);
	// the system says nothing of it: kept, never guessed away
	expect(hookedPidsIn(folder, probe)).toEqual([own]);
});

// S1-1: Windows gives a pid back to a later hooked process, whose hook appends to the same day's file after its own load
// line; a call it holds open across a read (a 5 s first byte) was kept as incomplete, its writer taken for gone.
const loadLine = (at: number) =>
	`{"t":${at},"pid":${process.pid},"type":"status","phase":"load","runtime":"node v24"}\n`;

test("S1-1: a pid reused by a later hooked process is the writer of the file's part after its own load line", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-writers-"));
	const file = join(folder, `${process.pid}.2026-12-22.jsonl`);
	const now = Date.now();
	const started = { ...probe, startedAt: () => new Map([[process.pid, now]]) };
	writeFileSync(file, loadLine(now - 300_000));
	// probed between the later process's start and its load line: not yet its writer
	expect(captureWriterIsGone(process.pid, file, started)).toBe(true);
	appendFileSync(
		file,
		`${loadLine(now + 50)}{"t":${now + 60},"type":"start","id":"${process.pid}-1"}\n`,
	);
	expect(captureWriterIsGone(process.pid, file, started)).toBe(false);
});

test("S1-1: a pid reused by a program that loads no hook stays gone", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-writers-"));
	const file = join(folder, `${process.pid}.2026-12-21.jsonl`);
	const now = Date.now();
	const started = { ...probe, startedAt: () => new Map([[process.pid, now]]) };
	writeFileSync(
		file,
		`${loadLine(now - 300_000)}{"t":${now - 299_000},"type":"done","id":"x"}\n`,
	);
	expect(captureWriterIsGone(process.pid, file, started)).toBe(true);
	expect(captureWriterIsGone(process.pid, file, started)).toBe(true);
});
