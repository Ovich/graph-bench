// A home's hub record, `<bench home>/hub.json` (index slice #1242 §4.4): where that home's index listens, which process,
// which version. The hub writes it; anything of the same home reads it, the instance's page for its hub link (T121).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface HubRecord {
	port: number;
	pid: number;
	version: string;
	startedAt: string;
}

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
