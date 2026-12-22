// T12: doctor judges the hook each attached server's own process loaded, from its status lines: an older hook (from its
// env file's NODE_OPTIONS) or one without store capture is said per server, whatever the bench's own `store capture: on`.
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
