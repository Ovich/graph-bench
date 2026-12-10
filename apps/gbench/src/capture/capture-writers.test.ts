// A capture writer is named the attached server when it is the process listening on the server's port, or in its tree;
// any other is "probably left from an earlier start". The system probe is replaced by a fake process table.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	livePidsIn,
	type ProcessProbe,
	writersOf,
	writerWords,
} from "./capture-writers";

// A CLI (100) starts a watcher (200), which starts the server (300) listening on 2024; 900 is an old server's leftover.
const probe: ProcessProbe = {
	listeningPid: (port) => (port === 2024 ? 300 : null),
	parents: () =>
		new Map([
			[100, 1],
			[200, 100],
			[300, 200],
			[900, 1],
		]),
};

test("the listening server and its whole tree are the attached server; another writer is left from an earlier start", () => {
	const writers = writersOf(
		[100, 200, 300, 900],
		["http://127.0.0.1:2024"],
		probe,
	);
	expect(writers.map(writerWords)).toEqual([
		"pid 100: the attached server at http://127.0.0.1:2024",
		"pid 200: the attached server at http://127.0.0.1:2024",
		"pid 300: the attached server at http://127.0.0.1:2024",
		"pid 900: not the attached server: probably left from an earlier start",
	]);
});

test("a server off this machine is never matched, and no process table is read without a local listener", () => {
	let tableRead = false;
	const writers = writersOf([300], ["https://agents.example.com"], {
		listeningPid: () => 300,
		parents: () => {
			tableRead = true;
			return new Map();
		},
	});
	expect(writers).toEqual([{ pid: 300, server: null }]);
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
