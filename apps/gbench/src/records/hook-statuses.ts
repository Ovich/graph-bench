// What the capture hooks said went wrong or fell short (T101): each `hook_error` and `seed_unlistable` status line, kept by
// the intake so `record`, doctor and the page say it; never swallowed in a capture file no one reads.
import type { Database } from "bun:sqlite";

export const HOOK_STATUSES_TABLE = `
CREATE TABLE IF NOT EXISTS hook_statuses (
	pid INTEGER NOT NULL, at TEXT NOT NULL, phase TEXT NOT NULL, text TEXT NOT NULL, PRIMARY KEY (pid, at, phase, text)
) WITHOUT ROWID;
`;

/** The status phases kept, and the field each says itself in. */
const KEPT_PHASES: Record<string, "error" | "reason"> = {
	hook_error: "error",
	seed_unlistable: "reason",
};

/** The hooks' errors since a time: how many, and the first and last one's words, each `<where> in <graph>: <error>`. */
interface HookErrors {
	count: number;
	first: string;
	last: string;
}

/** The hooks' errors split by the hook that wrote them: the hook loaded now's, red; an older hook's, one quiet count. */
export interface HookErrorsSplit {
	now?: HookErrors;
	earlier?: { count: number; last: string };
}

/** The `load` rows kept: the hook build a process loaded, so an error is told apart by the hook that wrote it. */
const LOAD_PHASE = "load";

/** `store put, before in intake_js: Error: …` (L-d): where in the hook it failed and its graph, when the hook said them;
 * a hook of before L-d said the error alone. */
const statusTextOf = (
	line: Record<string, unknown>,
	field: "error" | "reason",
): string => {
	const words = String(line[field] ?? "");
	if (typeof line.where !== "string") return words;
	const graph = typeof line.graph === "string" ? ` in ${line.graph}` : "";
	return `${line.where}${graph}: ${words}`;
};

/** A read of the table, none where a reader opened records no writer has given it yet. */
function unlessNoTable<T>(read: () => T, none: T): T {
	try {
		return read();
	} catch {
		return none;
	}
}

export function hookStatusReadsOf(database: Database) {
	return {
		/**
		 * The hook errors written since `since` (ISO; all when none), split by the hook build that wrote each: the one
		 * `isLoadedNow` says is loaded now, or an older one (one that named no build included); empty when none.
		 */
		errorsSince: (
			since: string | undefined,
			isLoadedNow: (hook: string | null) => boolean,
		): HookErrorsSplit => {
			const rows = unlessNoTable(
				() =>
					database
						.query<{ text: string; hook: string | null }, [string]>(
							`SELECT e.text, (SELECT l.text FROM hook_statuses l WHERE l.pid = e.pid AND l.phase = 'load' AND l.at <= e.at
							ORDER BY l.at DESC LIMIT 1) AS hook FROM hook_statuses e WHERE e.phase = 'hook_error' AND e.at >= ? ORDER BY e.at`,
						)
						.all(since ?? ""),
				[],
			);
			const now = rows.filter(({ hook }) => isLoadedNow(hook));
			const earlier = rows.filter(({ hook }) => !isLoadedNow(hook));
			return {
				...(now.length
					? {
							now: {
								count: now.length,
								first: now[0]?.text ?? "",
								last: now.at(-1)?.text ?? "",
							},
						}
					: {}),
				...(earlier.length
					? {
							earlier: {
								count: earlier.length,
								last: earlier.at(-1)?.text ?? "",
							},
						}
					: {}),
			};
		},
		/** Each declared prefix a store could not list, as the hook said it. */
		unlistable: (): string[] =>
			unlessNoTable(
				() =>
					database
						.query<{ text: string }, []>(
							"SELECT DISTINCT text FROM hook_statuses WHERE phase = 'seed_unlistable' ORDER BY text",
						)
						.all()
						.map(({ text }) => text),
				[],
			),
	};
}

export function hookStatusWritesOf(database: Database) {
	return {
		...hookStatusReadsOf(database),
		/** A status line read from a capture file; kept when its phase is one said (above), once however often read. */
		add: (
			line: { pid?: unknown; t?: unknown; phase?: unknown } & Record<
				string,
				unknown
			>,
		) => {
			if (typeof line.t !== "number") return;
			const pid = Number(line.pid) || 0;
			const at = new Date(line.t).toISOString();
			// the hook build a process runs, from its load line, or a hook error that says it (older hooks said neither)
			if (
				typeof line.hook === "string" &&
				(line.phase === LOAD_PHASE || line.phase === "hook_error")
			)
				database.run(
					"INSERT OR IGNORE INTO hook_statuses (pid, at, phase, text) VALUES (?, ?, ?, ?)",
					[pid, at, LOAD_PHASE, line.hook],
				);
			const field = KEPT_PHASES[String(line.phase)];
			if (!field) return;
			database.run(
				"INSERT OR IGNORE INTO hook_statuses (pid, at, phase, text) VALUES (?, ?, ?, ?)",
				[pid, at, String(line.phase), statusTextOf(line, field)],
			);
		},
	};
}

/** `hook error ×3, last: <where> in <graph>: <error>`: how the hooks' errors are said, by `record`, doctor and the page
 * alike (L-d). */
export const hookErrorsText = (errors: HookErrors) =>
	`hook error ×${errors.count}, last: ${errors.last}`;

/** `910 before 0.3.0-ab12, none since`: an older hook's errors, folded, never counted as now's; `none since` while the
 * hook loaded now has none. */
export const earlierHookErrorsText = (
	{
		now,
		earlier,
	}: HookErrorsSplit & Required<Pick<HookErrorsSplit, "earlier">>,
	loadedNow: string,
) => `${earlier.count} before ${loadedNow}${now ? "" : ", none since"}`;

/** Doctor's line (L-d): what fails, and what to do. */
export const hookErrorsAdvice = (errors: HookErrors) =>
	`${hookErrorsText(errors)} · the app's calls went through untouched, but the recording misses what that step keeps: update graph-bench, and if it goes on, report this line`;
