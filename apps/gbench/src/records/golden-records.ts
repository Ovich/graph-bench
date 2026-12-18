// The project's golden samples in the records (node-replay §3 compare): one row each by id, replaced whole when stored
// again under the same id. What they mean is `compare/`'s.
import type { Database } from "bun:sqlite";
import type { GoldenSample } from "@graph-bench/contracts";

export interface GoldenSampleRecord {
	sample: GoldenSample;
	at: string;
}

interface GoldenRow {
	sample: string;
	at: string;
}

export function goldenReadsOf(database: Database) {
	return {
		golden: {
			/** The person's newest ok, and the set it was given on. */
			approval: ():
				| { words: string; fingerprint: string; at: string }
				| undefined =>
				database
					.query<{ words: string; fingerprint: string; at: string }, []>(
						"SELECT words, fingerprint, at FROM golden_oks ORDER BY rowid DESC LIMIT 1",
					)
					.get() ?? undefined,
			list: (): GoldenSampleRecord[] =>
				database
					.query<GoldenRow, []>(
						"SELECT sample, at FROM golden_samples ORDER BY id",
					)
					.all()
					.map((row) => ({ sample: JSON.parse(row.sample), at: row.at })),
		},
	};
}

export function goldenWritesOf(database: Database, now: () => string) {
	const reads = goldenReadsOf(database);
	return {
		golden: {
			...reads.golden,
			store: (samples: readonly GoldenSample[]) =>
				database.transaction(() => {
					for (const sample of samples)
						database.run(
							"INSERT OR REPLACE INTO golden_samples (id, sample, why, at) VALUES (?, ?, ?, ?)",
							[sample.id, JSON.stringify(sample), sample.why, now()],
						);
				})(),
			approve: (words: string, fingerprint: string) => {
				database.run(
					"INSERT INTO golden_oks (words, fingerprint, at) VALUES (?, ?, ?)",
					[words, fingerprint, now()],
				);
			},
			drop: (id: string): boolean =>
				database.run("DELETE FROM golden_samples WHERE id = ?", [id]).changes >
				0,
		},
	};
}
