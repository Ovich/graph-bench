// The hub's record, `<bench home>/hub.json` (index slice #1242 §4.4): where the index listens, which process, which
// version. The only file the hub writes besides deleting a dead home.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectFolderOf } from "../instance";
import { openUrlAt } from "../lib/bench-home";
import { folderHash } from "../lib/folder-hash";

export { hubPort, hubUrlOf } from "../lib/bench-home";

interface HubRecord {
	port: number;
	pid: number;
	version: string;
	startedAt: string;
}

/** A project's page by way of the index: it answers when the project's bench has ended too, starting it first. */
export const openUrlOf = (hubUrl: string, folder: string): string =>
	openUrlAt(hubUrl, folderHash(projectFolderOf(folder)));

/** A home in a few letters, for a link to say which one it was made in. */
export const homeMarkOf = (benchHome: string): string =>
	folderHash(benchHome).slice(0, 6);

/**
 * One place of a project's page by way of the index. Another home's index may answer on the same port by the time it is
 * opened, and know the project too: the link says its home, and that index refuses it.
 */
export const placeUrlOf = (
	hubUrl: string,
	folder: string,
	benchHome: string,
	place: string,
): string =>
	`${openUrlOf(hubUrl, folder)}?home=${homeMarkOf(benchHome)}#${place}`;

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
