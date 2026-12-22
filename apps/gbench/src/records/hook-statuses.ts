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

/** The hooks' errors since a time: how many, and the first one's words. */
export interface HookErrors {
	count: number;
	first: string;
}

/** A read of the table, none where a reader opened records no writer has given it yet. */
function unlessNoTable<T>(read: () => T, none: T): T {
	try {
		return read();
	} catch {
		return none;
	}
}

export function hookStatusesOf(database: Database) {
	return {
		/** A status line read from a capture file; kept when its phase is one said (above), once however often read. */
		add: (
			line: { pid?: unknown; t?: unknown; phase?: unknown } & Record<
				string,
				unknown
			>,
		) => {
			const field = KEPT_PHASES[String(line.phase)];
			if (!field || typeof line.t !== "number") return;
			database.run(
				"INSERT OR IGNORE INTO hook_statuses (pid, at, phase, text) VALUES (?, ?, ?, ?)",
				[
					Number(line.pid) || 0,
					new Date(line.t).toISOString(),
					String(line.phase),
					String(line[field] ?? ""),
				],
			);
		},
		/** The hook errors written since `since` (ISO; all when none); undefined when none. */
		errorsSince: (since = ""): HookErrors | undefined => {
			const row = unlessNoTable(
				() =>
					database
						.query<{ count: number; first: string | null }, [string, string]>(
							`SELECT COUNT(*) AS count, (SELECT text FROM hook_statuses WHERE phase = 'hook_error' AND at >= ?
							ORDER BY at LIMIT 1) AS first FROM hook_statuses WHERE phase = 'hook_error' AND at >= ?`,
						)
						.get(since, since),
				null,
			);
			return row?.count
				? { count: row.count, first: row.first ?? "" }
				: undefined;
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

/** `hook error ×3: <first message>`: how the hooks' errors are said, by `record`, doctor and the page alike. */
export const hookErrorsText = (errors: HookErrors) =>
	`hook error ×${errors.count}: ${errors.first}`;
