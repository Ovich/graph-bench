// The business-case descriptions kept (sequential-testing §2.9, #D17): one per case or conversation, written once and
// never asked again. A case's key is the entry the tags program described; a conversation's, its key (`Cases.threadsOf`).
// Until the judging agent describes them (SQ7b, deferred), only the tags program writes here.
import type { Database } from "bun:sqlite";

type DescribedKind = "case" | "conversation";
type DescriptionSource = "tags" | "judging agent";

export function caseDescriptionReadsOf(database: Database) {
	return {
		caseDescriptions: {
			/** The description kept for this case or conversation; none when none was ever given. */
			get: (kind: DescribedKind, key: string): string | undefined =>
				database
					.query<{ text: string }, [string, string]>(
						"SELECT text FROM case_descriptions WHERE key = ? AND kind = ?",
					)
					.get(key, kind)?.text,
		},
	};
}

export function caseDescriptionWritesOf(database: Database, now: () => string) {
	const reads = caseDescriptionReadsOf(database);
	return {
		caseDescriptions: {
			...reads.caseDescriptions,
			/** Keeps a description the first time one is given for the key; a later one changes nothing. */
			keep: (
				kind: DescribedKind,
				key: string,
				text: string,
				source: DescriptionSource,
			): void => {
				database.run(
					"INSERT OR IGNORE INTO case_descriptions (key, kind, text, source, at) VALUES (?, ?, ?, ?, ?)",
					[key, kind, text, source, now()],
				);
			},
		},
	};
}
