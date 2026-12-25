// T125: doctor's line to serve the project is the brief's, in record form where the store capture can work.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Capture } from "../capture";
import { START_SERVER_HINT } from "../lib/langgraph-dev-command";
import { Project } from "../project";
import { Records } from "../records";
import { doctor, refusedAddressNextOf } from ".";

const saved = {
	GBENCH_HOME: process.env.GBENCH_HOME,
	GBENCH_NO_HUB: process.env.GBENCH_NO_HUB,
	GBENCH_NO_DISCOVER: process.env.GBENCH_NO_DISCOVER,
};
beforeAll(() => {
	process.env.GBENCH_HOME = mkdtempSync(
		join(tmpdir(), "gbench-doctor-next-home-"),
	);
	process.env.GBENCH_NO_HUB = "1";
	process.env.GBENCH_NO_DISCOVER = "1";
});
afterAll(() => {
	for (const [name, value] of Object.entries(saved))
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
});

test("T125: a JS project's serve line in doctor is the brief's: `gbench record -- …` where the store capture works", async () => {
	const folder = join(
		mkdtempSync(join(tmpdir(), "gbench-doctor-next-")),
		"app",
	);
	mkdirSync(folder);
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({ node_version: "20", graphs: { agent: "./g.ts:graph" } }),
	);
	writeFileSync(join(folder, "g.ts"), "export const graph = 1;");
	const report = await doctor(folder, { home: process.env.GBENCH_HOME });
	const config = Project.find(folder);
	if (!config) throw new Error("no config");
	const brief = Capture.servedRecordedLine(
		"js",
		Project.startCommand(config, folder, 2024),
	);
	expect(report.langgraphConfig?.startCommand).toBe(brief);
	if (Capture.storeCaptureLine() === "store capture: on")
		expect(brief).toStartWith("gbench record -- ");
});

test("V3-12: an address refused by `doctor --url` offers each attached server's doctor line, never a default port", async () => {
	const folder = join(
		mkdtempSync(join(tmpdir(), "gbench-doctor-next-")),
		"app",
	);
	mkdirSync(folder);
	const home = process.env.GBENCH_HOME as string;
	expect(refusedAddressNextOf(folder, home)).toEqual(["gbench doctor"]);
	const records = Records.open(folder, { home, clock: () => new Date() });
	records.servers.upsert({
		url: "http://127.0.0.1:2193",
		language: "python",
		state: "up",
	});
	records.close();
	expect(refusedAddressNextOf(folder, home)).toEqual([
		"gbench doctor --url http://127.0.0.1:2193",
	]);
});

test("V8-10: an attached server that refuses ends doctor on the start hint, then a next: line, never on the hint", async () => {
	const folder = join(
		mkdtempSync(join(tmpdir(), "gbench-doctor-next-")),
		"app",
	);
	mkdirSync(folder);
	const home = process.env.GBENCH_HOME as string;
	// a port nothing listens on: taken, then given back
	const taken = Bun.listen({
		hostname: "127.0.0.1",
		port: 0,
		socket: { data() {} },
	});
	const url = `http://127.0.0.1:${taken.port}`;
	taken.stop(true);
	const records = Records.open(folder, { home, clock: () => new Date() });
	records.servers.upsert({ url, language: "js", state: "up" });
	records.close();
	const report = await doctor(folder, { home });
	expect(report.next).toEqual([START_SERVER_HINT, "gbench"]);
});
