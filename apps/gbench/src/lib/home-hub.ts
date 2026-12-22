// A home's hub record, `<bench home>/hub.json` (index slice #1242 §4.4): where that home's index listens, which process,
// which version. The hub writes it; anything of the same home reads it, the instance's page for its hub link (T121).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hubUrlOf, isOwnHome } from "./bench-home";
import { processIsAlive } from "./process-alive";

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

/**
 * CI and `GBENCH_NO_HUB` start no index, and link to none; nor does a home other than the person's own (a test's
 * `GBENCH_HOME`) unless `GBENCH_PORT` names its index's port (T121): it never takes 4174, where the person's index may be.
 */
export function hubSkipped(
	env: Record<string, string | undefined> = process.env,
): boolean {
	const otherHome =
		Boolean(env.GBENCH_HOME) && !isOwnHome(env.GBENCH_HOME as string);
	return (
		Boolean(env.CI) ||
		Boolean(env.GBENCH_NO_HUB) ||
		(otherHome && !env.GBENCH_PORT)
	);
}

/**
 * This home's own index, when it runs (T121): from the hub record of the same home, its process alive; none under
 * `GBENCH_NO_HUB` or CI. Never the default port another home's index may hold.
 */
export function homeHubUrlOf(
	benchHome: string,
	env: Record<string, string | undefined> = process.env,
): string | undefined {
	if (hubSkipped(env)) return undefined;
	const record = readHubRecord(benchHome);
	return record && processIsAlive(record.pid)
		? hubUrlOf(record.port)
		: undefined;
}
