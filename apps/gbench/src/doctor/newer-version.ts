// Whether a newer graph-bench is on npm (field-019#D8): asked of the registry at most once a day, the answer kept in
// the bench home. Never an error for `doctor`, and it sends nothing of the project or the human.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
	LATEST_VERSION_CACHE_FILE,
	LATEST_VERSION_FETCH_TIMEOUT_MS,
	LATEST_VERSION_URL,
	UPDATE_CHECK_EVERY_MS,
} from "./consts";

interface CachedLatest {
	checkedAt: string;
	latest: string;
}

interface UpdateCheck {
	/** The folder that holds `projects/`. */
	benchHome: string;
	/** The running version. */
	current: string;
	/** The runtime's `fetch`, injected so a test needs no network. */
	fetchLatest?: typeof fetch;
	env?: Record<string, string | undefined>;
	now?: () => Date;
}

/** `major.minor.patch` as numbers; undefined for anything else, a pre-release included. */
function numbersOf(version: string): [number, number, number] | undefined {
	const found = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
	return found
		? [Number(found[1]), Number(found[2]), Number(found[3])]
		: undefined;
}

function isNewer(latest: string, current: string): boolean {
	const [latestNumbers, currentNumbers] = [
		numbersOf(latest),
		numbersOf(current),
	];
	if (!latestNumbers || !currentNumbers) return false;
	for (const [index, number] of latestNumbers.entries()) {
		const running = currentNumbers[index] ?? 0;
		if (number !== running) return number > running;
	}
	return false;
}

function cachedLatest(file: string): CachedLatest | undefined {
	if (!existsSync(file)) return undefined;
	try {
		const cached = JSON.parse(
			readFileSync(file, "utf8"),
		) as Partial<CachedLatest>;
		return typeof cached.checkedAt === "string" &&
			typeof cached.latest === "string"
			? { checkedAt: cached.checkedAt, latest: cached.latest }
			: undefined;
	} catch {
		return undefined;
	}
}

async function latestFromRegistry(
	fetchLatest: typeof fetch,
): Promise<string | undefined> {
	try {
		const response = await fetchLatest(LATEST_VERSION_URL, {
			signal: AbortSignal.timeout(LATEST_VERSION_FETCH_TIMEOUT_MS),
		});
		if (!response.ok) return undefined;
		const body = (await response.json()) as { version?: unknown };
		return typeof body.version === "string" ? body.version : undefined;
	} catch {
		return undefined;
	}
}

/** The newer version npm holds, or undefined: none, a failed check, or a check skipped under `CI` / `GBENCH_NO_UPDATE_CHECK`. */
export async function newerVersionOf(
	check: UpdateCheck,
): Promise<string | undefined> {
	const env = check.env ?? process.env;
	if (env.CI || env.GBENCH_NO_UPDATE_CHECK) return undefined;
	const now = (check.now ?? (() => new Date()))();
	const file = join(check.benchHome, LATEST_VERSION_CACHE_FILE);
	const cached = cachedLatest(file);
	const fresh =
		cached &&
		now.getTime() - Date.parse(cached.checkedAt) < UPDATE_CHECK_EVERY_MS;
	const latest = fresh
		? cached.latest
		: await latestFromRegistry(check.fetchLatest ?? fetch);
	if (latest === undefined) return undefined;
	if (!fresh)
		try {
			mkdirSync(dirname(file), { recursive: true });
			writeFileSync(
				file,
				JSON.stringify({ checkedAt: now.toISOString(), latest }),
			);
		} catch {
			// a folder that cannot be written only means the next doctor asks again
		}
	return isNewer(latest, check.current) ? latest : undefined;
}

/** The line `doctor` prints when npm holds a newer version (US7). */
export const newerVersionLine = (latest: string, current: string): string =>
	`graph-bench ${latest} is out (this is ${current}): the graph-bench skill brings it, once the person updates the skill; until then, keep to the version the skill names`;
