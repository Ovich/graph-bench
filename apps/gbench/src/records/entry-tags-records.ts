// What the tags program gave each entry (store-capture §3a, T52): its tags and, when it answered \`{ tags, description }\`,
// the business case it described (sequential-testing §2.9), kept under a hash of the program, the input and the seed.
import type { Database } from "bun:sqlite";
import type { TaggedBy } from "./entries-records";

/** What the tags program gave an entry: its tags, and the business case it described, when it did. */
export interface TagsGiven {
	tags: string[];
	description?: string;
}

export function entryTagsOf(database: Database) {
	return {
		/** What an entry was given under this hash and rule, when one was: a duplicate takes it, the program not run. */
		tagsUnder: (tagsHash: string, rule: number): TagsGiven | undefined => {
			const row = database
				.query<{ tags: string; description: string | null }, [string, number]>(
					"SELECT tags, description FROM entries WHERE tags_hash = ? AND tags_rule = ? AND tags IS NOT NULL LIMIT 1",
				)
				.get(tagsHash, rule);
			return row
				? {
						tags: JSON.parse(row.tags),
						...(row.description ? { description: row.description } : {}),
					}
				: undefined;
		},
		setTags: (
			entry: string,
			{ tags, description }: TagsGiven,
			tagsHash: string,
			by: TaggedBy,
		) =>
			database.run(
				"UPDATE entries SET tags = ?, description = ?, tags_hash = ?, tags_program = ?, tags_rule = ? WHERE entry = ?",
				[
					JSON.stringify(tags),
					description ?? null,
					tagsHash,
					by.program,
					by.rule,
					entry,
				],
			),
	};
}
