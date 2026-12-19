// The hub's record, `<bench home>/hub.json` (index slice #1242 §4.4): where the index listens, which process, which
// version. The only file the hub writes besides deleting a dead home.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectFolderOf } from "../instance/instance-record";
import { folderHash } from "../lib/folder-hash";

interface HubRecord {
	port: number;
	pid: number;
	version: string;
	startedAt: string;
}

/** The index's port: 4174, or `GBENCH_PORT` (the hub's alone; the benches keep their own range). */
const DEFAULT_HUB_PORT = 4174;

export function hubPort(
	env: Record<string, string | undefined> = process.env,
): number {
	const asked = Number.parseInt(env.GBENCH_PORT ?? "", 10);
	return Number.isInteger(asked) && asked > 0 && asked < 65536
		? asked
		: DEFAULT_HUB_PORT;
}

export const hubUrlOf = (port: number) => `http://localhost:${port}/`;

/** A project's page by way of the index: it answers when the project's bench has ended too, starting it first. */
export const openUrlOf = (hubUrl: string, folder: string): string =>
	`${hubUrl}open/${folderHash(projectFolderOf(folder))}`;

const recordPath = (benchHome: string) => join(benchHome, "hub.json");

export function readHubRecord(benchHome: string): HubRecord | null {
	try {
		return JSON.parse(readFileSync(recordPath(benchHome), "utf8")) as HubRecord;
	} catch {
		return null;
	}
}

export function writeHubRecord(benchHome: string, record: HubRecord): void {
	mkdirSync(benchHome, { recursive: true });
	writeFileSync(recordPath(benchHome), JSON.stringify(record, null, 2));
}

export function removeHubRecord(benchHome: string): void {
	rmSync(recordPath(benchHome), { force: true });
}
