// The project's comparisons in the records (node-replay §3 compare): what each drew and gave its judges, and every answer
// read back, one row per judged item and criterion. What they mean is `compare/`'s; this is only their rows. A judgement is
// never replaced: the first answer for an item stands.
import type { Database } from "bun:sqlite";
import type { RubricCriterion } from "@graph-bench/contracts";
import { parsesKept } from "../lib/parses-kept";
import { keptUntilChangedOf, tablesMarkOf } from "./change-topics";

export type JudgedSide = "a" | "b";

/** One drawn pair: a case, a sample of each version. */
export interface DrawnPair {
	id: string;
	case: string;
	a: string;
	b: string;
}

/**
 * T143: what an item was handed out as, hashed (its question, case and the lines shown): within one experiment, an item
 * handed out as one already answered takes that answer, and no judge is asked it again.
 */
interface ItemHandedOut {
	handedOutAs?: string;
}

/**
 * A judge's file: the reading it grades, the items in it, where its answers go. `reused`: items whose identical hand-out
 * a judge already answered, their answers recorded at the draw; no such file is written or handed out (T143).
 */
export type JudgeFileRecord =
	| {
			grader: "pairwise";
			path: string;
			answers: string;
			reading: string;
			/** Blind ids, each a pair shown with `first` as reply A. */
			items: ({
				id: string;
				pair: string;
				first: JudgedSide;
			} & ItemHandedOut)[];
			/** Items read partly in another file, handed out again smaller: the how-manyeth time (T49). */
			smaller?: number;
			reused?: true;
	  }
	| {
			grader: "single";
			path: string;
			answers: string;
			reading: string;
			/** Each output is answered yes or no, not graded. */
			isYesOrNo?: true;
			/** The second grading of a self-check, by another judge. */
			again?: true;
			/** Reply ids, each the same text of one case, read once for every sample that gave it. */
			items: ({ id: string; samples: string[] } & ItemHandedOut)[];
			/** Items read partly in another file, handed out again smaller: the how-manyeth time (T49). */
			smaller?: number;
			reused?: true;
	  };

export interface ComparisonSetup {
	experiment: number;
	a: string;
	b: string;
	selfCheck: boolean;
	/**
	 * What a version is confirmed on: the test cases, or, the experiment having none, samples of the tuning cases no
	 * comparison had read; absent: its tuning cases as they are.
	 */
	set?: "test" | "fresh";
	/** The number of the questions that judge it, those in force at its draw. */
	rubric: number;
	/** The confidence its verdicts are read at, fixed at the draw. */
	confidence: number;
	/** What each case counts as: its thread, or one it shares an input with; cases of one count as one. */
	threads: Record<string, string>;
	/** The fewest of them a verdict is read on, as the confidence asks. */
	least: number;
	/**
	 * Which judging of these samples under this rubric it is, from the second on; on fresh samples, which try at
	 * confirming the version.
	 */
	judging?: number;
	/** The versions tried by then, the original aside. */
	tried: number;
	/** On the test cases: which look at them this was, from 1, and the other experiments that had looked. */
	look?: number;
	lookedIn?: number[];
	/** The questions judged, as they were then. */
	criteria: RubricCriterion[];
	/** The references its checks read, as a fingerprint: others ask for a new comparison. */
	references?: string;
	folder: string;
	pairs: DrawnPair[];
	files: JudgeFileRecord[];
	/**
	 * The samples that count as the worst there is, no judge asked: their replay failed on the version itself, or they gave
	 * one reading nothing to read where the version they are compared with did.
	 */
	failed?: { sample: string; why: string; reading?: string }[];
	/** Each version's cases with no sample, or fewer than the `n` its rounds asked for, of those there are. */
	missing?: {
		version: string;
		cases: string[];
		short: string[];
		of: number;
		n: number;
	}[];
	/** How many replays of a version ran past the time limit until then: not counted, whether sent again or not. */
	tooLong?: { version: string; replays: number }[];
	leftOut: { sample: string; reading: string; why: string }[];
	/**
	 * Drawn under whole reads (T49): files a judge reads whole, only answers read whole counted. One drawn before is drawn
	 * again on its samples, and is no earlier judging of them.
	 */
	wholeReads?: true;
	/** Items still read partly after every smaller hand-out: never counted (T49). */
	unreadWhole?: { reading: string; case: string; item: string }[];
	checksFailed: string[];
	/** Each sample's text as its judges read it, per readings that read it alike, kept at the draw (GUI-2). */
	readTexts: { sample: string; readings: string[]; text: string }[];
	/** Each pair's `### store read` as shown before its outputs (T55), kept for a smaller hand-out to show it too (T97 #6). */
	storeReads?: { pair: string; text: string }[];
}

export interface ComparisonRecord {
	n: number;
	setup: ComparisonSetup;
	at: string;
}

/**
 * One answer: a pairwise pick as the first version's share (1, ½ on a tie, 0), a single grade, a check's pass (1) or
 * fail (0). `from` is the answers file it came from, `checks`, `settled` (two equal replies, a tie) or `failed` (a failed
 * sample: its pair, or itself where graded alone).
 */
export interface JudgementRecord {
	from: string;
	item: string;
	reading: string;
	value: number;
	why?: string;
	/** When it was read in (T149); none in older records. */
	at?: string;
}

/** Where an answer no judge wrote comes from: the draw gave it, so a redraw gives its own instead (T99). */
export const DRAWN_ANSWER_SOURCES = ["checks", "settled", "failed"] as const;

interface ComparisonRow {
	n: number;
	setup: string;
	at: string;
}

interface JudgementRow {
	from_file: string;
	item: string;
	reading: string;
	value: number;
	why: string | null;
	at: string | null;
}

/** How much setup text is kept parsed: a project's comparisons are tens of MB, a few megabytes each at most. */
const SETUP_CHARACTERS_KEPT = 64_000_000;

/**
 * P-2: each comparison's setup as last parsed, with the text it was parsed from: a write elsewhere in the records parses
 * none again, only a setup whose text changed. The same text always parses the same, whichever records it came from.
 */
const parsedSetups = parsesKept<ComparisonSetup>(SETUP_CHARACTERS_KEPT);

const comparisonOf = (row: ComparisonRow): ComparisonRecord => ({
	n: row.n,
	setup: parsedSetups.parsed(row.n, row.setup),
	at: row.at,
});

const answerMoved = (event: string, row: "NEW" | "OLD") =>
	`CREATE TRIGGER IF NOT EXISTS comparison_marked_on_${event} AFTER ${event.toUpperCase()} ON judgements BEGIN
	INSERT INTO comparison_marks (comparison, n) VALUES (${row}.comparison, 1) ON CONFLICT (comparison) DO UPDATE SET n = n + 1; END;`;

/**
 * A count per comparison every write to its answers moves, by trigger: an answer to one leaves the others' as read. Made
 * at open (`IF NOT EXISTS`: an existing home gains them in place; a comparison with no row stands at 0).
 */
export const COMPARISON_MARKS = `
CREATE TABLE IF NOT EXISTS comparison_marks (comparison INTEGER PRIMARY KEY, n INTEGER NOT NULL);
${[answerMoved("insert", "NEW"), answerMoved("update", "NEW"), answerMoved("delete", "OLD")].join("\n")}
`;

export function comparisonReadsOf(database: Database) {
	// P-2: a setup is up to megabytes of JSON, read by every comparison's state beside it: parsed once per change
	const keptOf = keptUntilChangedOf(database);
	// kept while the comparisons stand: a judge's answer moves none of them
	const comparisonsMark = () => tablesMarkOf(database, ["comparisons"]);
	const kept = <T>(key: string, read: () => T): T =>
		keptOf(key, read, comparisonsMark);
	/** What a comparison's answers stand at; records opened before the counts were made (a read-only reader's), all of them. */
	const answersMark = (n: number) => () => {
		try {
			return `${
				database
					.query<{ n: number }, [number]>(
						"SELECT n FROM comparison_marks WHERE comparison = ?",
					)
					.get(n)?.n ?? 0
			}`;
		} catch {
			return tablesMarkOf(database, ["judgements"]);
		}
	};
	const comparisonsOf = (experiment: number): ComparisonRecord[] =>
		kept(`comparisons of ${experiment}`, () =>
			database
				.query<ComparisonRow, [number]>(
					"SELECT * FROM comparisons WHERE experiment = ? ORDER BY n",
				)
				.all(experiment)
				.map(comparisonOf),
		);
	return {
		comparisons: {
			get: (n: number): ComparisonRecord | undefined =>
				kept(`comparison ${n}`, () => {
					const row = database
						.query<ComparisonRow, [number]>(
							"SELECT * FROM comparisons WHERE n = ?",
						)
						.get(n);
					return row ? comparisonOf(row) : undefined;
				}),
			/** The newest comparisons, newest first: those the judges may still be answering. */
			newest: (most: number): ComparisonRecord[] =>
				kept(`newest comparisons ${most}`, () =>
					database
						.query<ComparisonRow, [number]>(
							"SELECT * FROM comparisons ORDER BY n DESC LIMIT ?",
						)
						.all(most)
						.map(comparisonOf),
				),
			/** Every look at test cases, of any experiment, oldest first. */
			onTest: (): ComparisonRecord[] =>
				kept("comparisons on test", () =>
					database
						.query<ComparisonRow, []>(
							"SELECT * FROM comparisons WHERE json_extract(setup, '$.set') = 'test' ORDER BY n",
						)
						.all()
						.map(comparisonOf),
				),
			/** The samples an experiment's comparisons have read. */
			readSamples: (experiment: number): Set<string> =>
				new Set(
					comparisonsOf(experiment).flatMap(({ setup }) =>
						setup.pairs.flatMap(({ a, b }) => [a, b]),
					),
				),
			/** An experiment's comparisons, oldest first. */
			of: comparisonsOf,
			judgements: (n: number): JudgementRecord[] =>
				keptOf(
					`judgements ${n}`,
					() =>
						database
							.query<JudgementRow, [number]>(
								"SELECT from_file, item, reading, value, why, at FROM judgements WHERE comparison = ? ORDER BY rowid",
							)
							.all(n)
							.map((row) => ({
								from: row.from_file,
								item: row.item,
								reading: row.reading,
								value: row.value,
								...(row.why === null ? {} : { why: row.why }),
								...(row.at === null ? {} : { at: row.at }),
							})),
					answersMark(n),
				),
		},
	};
}

export function comparisonWritesOf(database: Database, now: () => string) {
	const reads = comparisonReadsOf(database);
	return {
		comparisons: {
			...reads.comparisons,
			/** A new comparison of the experiment, its setup made knowing its number (its folder is named by it). */
			add: (
				experiment: number,
				setupOf: (n: number) => ComparisonSetup,
			): ComparisonRecord =>
				database.transaction(() => {
					const at = now();
					const n = Number(
						database.run(
							"INSERT INTO comparisons (experiment, setup, at) VALUES (?, '{}', ?)",
							[experiment, at],
						).lastInsertRowid,
					);
					const setup = setupOf(n);
					database.run("UPDATE comparisons SET setup = ? WHERE n = ?", [
						JSON.stringify(setup),
						n,
					]);
					return { n, setup, at };
				})(),
			/**
			 * Drawn again in place: only while no judgement of a judge is recorded (the caller checks the files). The old
			 * draw's own answers go with it: the new one's alone count (T99).
			 */
			redraw: (n: number, setup: ComparisonSetup) =>
				database.transaction(() => {
					database.run("UPDATE comparisons SET setup = ?, at = ? WHERE n = ?", [
						JSON.stringify(setup),
						now(),
						n,
					]);
					database.run(
						`DELETE FROM judgements WHERE comparison = ? AND from_file IN (${DRAWN_ANSWER_SOURCES.map(() => "?").join(", ")})`,
						[n, ...DRAWN_ANSWER_SOURCES],
					);
				})(),
			/** Its judge files as they are now: items read partly moved into smaller files (T49); no judgement is touched. */
			refiled: (n: number, setup: ComparisonSetup) => {
				database.run("UPDATE comparisons SET setup = ? WHERE n = ?", [
					JSON.stringify(setup),
					n,
				]);
			},
			/** The answers read; one already recorded for the same file, item and reading stays as it was. */
			judged: (n: number, judgements: readonly JudgementRecord[]): number => {
				const keyOf = ({ from, item, reading }: JudgementRecord) =>
					`${from}\n${item}\n${reading}`;
				const held = new Set(reads.comparisons.judgements(n).map(keyOf));
				// the files are read again at every poll: most hold nothing new, and nothing is written
				const given = judgements.filter((each) => !held.has(keyOf(each)));
				if (!given.length) return 0;
				return database.transaction(() => {
					let added = 0;
					for (const each of given)
						added += database.run(
							`INSERT OR IGNORE INTO judgements (comparison, from_file, item, reading, value, why, at)
							 VALUES (?, ?, ?, ?, ?, ?, ?)`,
							[
								n,
								each.from,
								each.item,
								each.reading,
								each.value,
								each.why ?? null,
								each.at ?? now(),
							],
						).changes;
					return added;
				})();
			},
		},
	};
}
