// T12: doctor judges the hook each attached server's own process loaded, from its status lines: an older hook (from its
// env file's NODE_OPTIONS) or one without store capture is said per server, whatever the bench's own `store capture: on`.
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Capture, thisBuildsHook } from "../capture";
import { hookLoadedIn } from "../capture/capture-state";
import { doctorText } from ".";

const report = {
	servers: [],
	auth: "auth: none",
	prices: "prices: shipped",
	instance: null,
	langgraphConfig: {
		configFile: "langgraph.json",
		language: "js" as const,
		graphs: ["intake"],
		problems: [],
		startCommand: "pnpm run serve --no-reload",
	},
	captureWriters: [],
	storeCapture: "store capture: on",
	anyServerDown: false,
	next: [],
};

function hookFile(...lines: object[]): string {
	const file = join(mkdtempSync(join(tmpdir(), "gbench-hook-")), "4242.jsonl");
	writeFileSync(
		file,
		lines.map((line) => `${JSON.stringify(line)}\n`).join(""),
	);
	return file;
}

test("a server whose process loaded an older hook, naming no version, is said: no store capture, and how to start it", () => {
	const loaded = hookLoadedIn(
		hookFile({
			t: 1,
			pid: 4242,
			type: "status",
			phase: "load",
			runtime: "node v22.12.0",
			cwd: "C:/app",
		}),
	);
	expect(loaded).toEqual({ hook: null });
	const text = doctorText({
		...report,
		captureWriters: [
			{
				pid: 4242,
				server: "http://localhost:2024",
				...(loaded ? { loaded } : {}),
			},
		],
	});
	expect(text).toContain(
		"server http://localhost:2024: hook of an older gbench (it names no version), no store capture: start it with gbench record pnpm run serve --no-reload",
	);
});

test("a server whose hook says store capture is inactive is said so, with its reason", () => {
	const loaded = hookLoadedIn(
		hookFile(
			{
				t: 1,
				pid: 4242,
				type: "status",
				phase: "load",
				hook: "source",
				runtime: "node v22.12.0",
				cwd: "C:/app",
			},
			{
				t: 2,
				pid: 4242,
				type: "status",
				phase: "store_inactive",
				reason: "node v22.12.0 has no module.registerHooks",
			},
		),
	);
	const text = doctorText({
		...report,
		captureWriters: [
			{
				pid: 4242,
				server: "http://localhost:2024",
				...(loaded ? { loaded } : {}),
			},
		],
	});
	expect(text).toContain(
		"server http://localhost:2024: hook source, no store capture (node v22.12.0 has no module.registerHooks)",
	);
});

test("this bench's own hook with store capture adds no line", () => {
	const text = doctorText({
		...report,
		captureWriters: [
			{
				pid: 4242,
				server: "http://localhost:2024",
				loaded: { hook: "source" },
			},
		],
	});
	expect(text).not.toContain("server http://localhost:2024:");
});

test("T103: a live app on another build's hook is said by doctor and record's pool line: restart it to load this bench's", () => {
	const ours = thisBuildsHook();
	const said = `pid ${process.pid} runs the hook of 0.9.0-0123456789ab; restart it to load ${ours}'s`;
	const text = doctorText({
		...report,
		captureWriters: [
			{
				pid: process.pid,
				server: null,
				loaded: { hook: "0.9.0-0123456789ab" },
			},
			// this build's hook, or the source tree's: nothing to say
			{ pid: 1, server: null, loaded: { hook: ours } },
			{ pid: 2, server: null, loaded: { hook: "source" } },
		],
	});
	expect(text).toContain(said);
	expect(text).not.toContain("pid 1 runs");
	expect(text).not.toContain("pid 2 runs");
	// the pool line reads the live processes' files: this test's own process, as an app hooked by an older build
	const captureFolder = mkdtempSync(join(tmpdir(), "gbench-capture-"));
	writeFileSync(
		join(captureFolder, `${process.pid}.jsonl`),
		`${JSON.stringify({ t: Date.now(), pid: process.pid, type: "status", phase: "load", runtime: "node v24.0.0", cwd: "C:/app", hook: "0.9.0-0123456789ab" })}\n`,
	);
	expect(Capture.olderHookLines(captureFolder)).toEqual([said]);
});
