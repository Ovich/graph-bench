// Temporary bench homes for the hub's tests (index slice #1242 §9): a running, a stopped, a gone, a newer project home,
// and an instance record with no home dir. Never the real `~/.graph-bench`.
import { Database } from "bun:sqlite";
import {
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Records } from "../records";
import type { ListedRecord } from "./projects";

export interface TestHome {
	userHome: string;
	benchHome: string;
	/** Makes a project folder with records and an instance record; its key. */
	project: (
		name: string,
		options?: {
			runs?: {
				graph: string;
				run: string;
				startedAt: string;
				status?: string;
			}[];
			pid?: number | null;
			port?: number;
			gone?: boolean;
			newer?: boolean;
			noRecord?: boolean;
		},
	) => { key: string; folder: string; record: ListedRecord };
	/** An instance record whose home dir does not exist. */
	recordOnly: (key: string, folder: string) => ListedRecord;
}

export function testHome(): TestHome {
	const userHome = realpathSync(mkdtempSync(join(tmpdir(), "gbench-hub-")));
	const benchHome = join(userHome, ".graph-bench");
	mkdirSync(join(benchHome, "instances"), { recursive: true });
	const writeRecord = (key: string, record: ListedRecord) =>
		writeFileSync(
			join(benchHome, "instances", `${key}.json`),
			JSON.stringify(record),
		);
	return {
		userHome,
		benchHome,
		project(name, options = {}) {
			const folder = join(userHome, "work", name);
			mkdirSync(folder, { recursive: true });
			const records = Records.open(folder, {
				home: userHome,
				clock: () => new Date("2026-12-01T00:00:00Z"),
			});
			const home = records.project.recordsFolder;
			for (const each of options.runs ?? [])
				records.runs.create({
					graphId: each.graph,
					name: each.run,
					threadId: `t-${each.run}`,
					runId: `lg-${each.graph}-${each.run}`,
					startedBy: "graph-bench",
					byBench: true,
					worktree: "",
					commit: "",
					startedAt: each.startedAt,
				});
			records.close();
			const raw = new Database(join(home, "records.sqlite"));
			for (const each of options.runs ?? [])
				raw.run("UPDATE runs SET status = ? WHERE graph_id = ? AND name = ?", [
					each.status ?? "done",
					each.graph,
					each.run,
				]);
			if (options.newer) raw.run("UPDATE schema_version SET version = 999");
			raw.close();
			const key = basename(home);
			const record: ListedRecord = {
				folder,
				port: options.port ?? 47_200,
				secret: "s",
				pid: options.pid === undefined ? null : options.pid,
				startedAt: null,
			};
			if (!options.noRecord) writeRecord(key, record);
			if (options.gone) rmSync(folder, { recursive: true, force: true });
			return { key, folder, record };
		},
		recordOnly(key, folder) {
			const record: ListedRecord = {
				folder,
				port: 47_300,
				secret: "s",
				pid: null,
				startedAt: null,
			};
			writeRecord(key, record);
			return record;
		},
	};
}
