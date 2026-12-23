// What the parity tests share (T126): a project's context on a scratch home, its folder, bare gbench's text beside the
// page's status read at once, one fact said alike, the page's experiment files by path; each test file stops what they
// started after each test (`stopAll`).
import { expect } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliStatus } from "@graph-bench/contracts";
import { Discovery } from "../discovery";
import { Records } from "../records";
import { cliStatusOf } from "./cli-status";
import { type InstanceContext, verbRoutes } from "./verb-routes";

export const stops: (() => unknown)[] = [];

export function contextAt(folder: string): InstanceContext {
	const home = mkdtempSync(join(tmpdir(), "gbench-parity-"));
	const records = Records.open(folder, { home, clock: () => new Date() });
	stops.push(() => records.close());
	return {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
		defaultServers: [],
		runningServers: () => Promise.resolve([]),
	};
}

export const folderWith = (config?: string) => {
	const folder = join(mkdtempSync(join(tmpdir(), "gbench-parity-")), "app");
	mkdirSync(folder);
	if (config) writeFileSync(join(folder, "langgraph.json"), config);
	return folder;
};

/** Bare gbench's text and the page's status, read at once. */
export async function both(context: InstanceContext, args: string[] = []) {
	const brief = await verbRoutes.brief(context, {
		verb: "brief",
		args,
		flags: {},
		folder: context.folder,
	});
	// the servers as they answer now, as the brief asks them; the poll's are the watch's, as fresh within its grace
	const status: CliStatus = cliStatusOf(
		context,
		await Discovery.open(context.records, context).viewNow(),
	);
	return { lines: brief.text.split("\n"), status };
}

/** One fact: what the page shows is a line, or the end of a line, the CLI prints. */
export const parity = (
	lines: string[],
	fact: string,
	shown: string | undefined,
) => {
	expect({ fact, shown }).toEqual({ fact, shown: expect.any(String) });
	expect({
		fact,
		said: lines.some((line) => line.trim().endsWith(shown as string)),
	}).toEqual({ fact, said: true });
};

/** The page's experiment panel and stage, loaded by path: gbench's typecheck never takes in the page's DOM files. */
export const pageExperimentAt = (file: string) =>
	join(import.meta.dir, "..", "..", "..", "page", "src", "experiment", file);

/** What a test started, stopped after it: each parity test file runs this after each test. */
export const stopAll = () => {
	for (const stop of stops.splice(0)) stop();
};
