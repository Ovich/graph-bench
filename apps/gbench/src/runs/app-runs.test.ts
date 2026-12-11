// An app project's runs made from its captured calls (app-project#1261 §4, §5).
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { Calls } from "../calls";
import { callLines, folderWith, NOW } from "../calls/capture-fixture-files";
import { GROUPED_BY_PROCESS_LABEL, keepAppRun } from "./app-runs";

function appFolder(app: boolean) {
	const setup = folderWith();
	const { records, file } = setup;
	const kept = {
		kept: (call: Parameters<typeof keepAppRun>[2]) =>
			keepAppRun(records, records.project.folder, call),
	};
	writeFileSync(
		file(5),
		`${[
			...callLines(5, 1, NOW - 900, { node: "a", root_run_id: "inv-1" }),
			...callLines(5, 2, NOW - 800, { node: "b", root_run_id: "inv-1" }),
			...callLines(5, 3, NOW - 700, {
				node: "a",
				root_run_id: "inv-2",
				graph_id: "spike_graph",
			}),
			...callLines(5, 4, NOW - 600, { node: "a", thread_id: "t9" }),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, {
		...setup.intake,
		...(app ? { app: kept } : {}),
	});
	return records;
}

test("an app project's calls become runs: one per invoke, named by graph_id, else app; no marker groups by process and thread", () => {
	const runs = appFolder(true).runs.list({ limit: 10 });
	expect(
		runs.map((run) => [run.graphId, run.name, run.runId, run.startedBy]).sort(),
	).toEqual([
		["app", "r1", "inv-1", "app"],
		["app", "r2", "5:t9", "app"],
		["spike_graph", "r1", "inv-2", "app"],
	]);
	expect(runs.find((run) => run.runId === "5:t9")?.label).toBe(
		GROUPED_BY_PROCESS_LABEL,
	);
});

test("a server project makes no run from its calls", () => {
	expect(appFolder(false).runs.list({ limit: 10 })).toEqual([]);
});

test("a graph invoked inside another's node stays in the outer run, its nodes prefixed; listings count the run's calls", () => {
	const setup = folderWith();
	const { records, file } = setup;
	const outer = { root_run_id: "inv-9", root_graph_id: "application" };
	writeFileSync(
		file(6),
		`${[
			...callLines(6, 1, NOW - 900, {
				...outer,
				node: "rate",
				graph_id: "soft-skills",
			}),
			...callLines(6, 2, NOW - 800, {
				...outer,
				node: "ask",
				graph_id: "application",
			}),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, {
		...setup.intake,
		app: {
			kept: (call) => keepAppRun(records, records.project.folder, call),
		},
	});
	const [run] = records.runs.listings({ limit: 10 });
	expect([run?.graphId, run?.calls, run?.nodes]).toEqual([
		"application",
		2,
		["soft-skills › rate", "ask"],
	]);
});

test("an app graph a watch once marked unreachable is up again with its next call", () => {
	const setup = folderWith();
	const { records, file } = setup;
	records.graphs.upsert({
		graphId: "application",
		url: "app:",
		language: "js",
		state: "cant-reach",
	});
	writeFileSync(
		file(7),
		`${callLines(7, 1, NOW - 900, { node: "a", root_run_id: "inv-7", graph_id: "application" }).join("\n")}\n`,
	);
	Calls.captured.readNow(records, {
		...setup.intake,
		app: {
			kept: (call) => keepAppRun(records, records.project.folder, call),
		},
	});
	expect(records.graphs.get("application")?.state).toBe("up");
});

test("a call captured into an existing app run moves the project's change stamp, so the Cache view reads it (verify F1)", () => {
	const setup = folderWith();
	const { records, file } = setup;
	const intake = {
		...setup.intake,
		app: {
			kept: (call: Parameters<typeof keepAppRun>[2]) =>
				keepAppRun(records, records.project.folder, call),
		},
	};
	const first = callLines(7, 1, NOW - 900, { node: "a", root_run_id: "inv-1" });
	writeFileSync(file(7), `${first.join("\n")}\n`);
	Calls.captured.readNow(records, intake);
	const before = records.calls.changeStampOfProject();
	const second = callLines(7, 2, NOW - 800, {
		node: "b",
		root_run_id: "inv-1",
	});
	writeFileSync(file(7), `${[...first, ...second].join("\n")}\n`);
	Calls.captured.readNow(records, intake);
	expect(records.runs.list({ limit: 10 })).toHaveLength(1);
	expect(records.calls.changeStampOfProject()).not.toBe(before);
});
