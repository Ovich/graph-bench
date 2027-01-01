// The project's comparisons in the records (node-replay §3 compare): what each drew and gave its judges, and every answer
// read back, one row per judged item and criterion. What they mean is `compare/`'s; this is only their rows. A judgement is
// never replaced: the first answer for an item stands.
import type { Database } from "bun:sqlite";
import type { ReadText, RubricCriterion } from "@graph-bench/contracts";
import { parsesKept } from "../lib/parses-kept";
import { keptUntilChangedOf, tablesMarkOf } from "./change-topics";
import { isListedOf, startedOverOf } from "./experiments-records";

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

export interface LeftAlone {
	case: string;
	sample: string;
}

export interface ComparisonSetup {
	experiment: number;
	a: string;
	b: string;
	selfCheck: boolean;
	/** On the cases that confirm its version, which none had run on; absent: on those worked on. */
	isConfirming?: true;
	/** The number of the questions that judge it, those in force at its draw. */
	rubric: number;
	/** The confidence its verdicts are read at, fixed at the draw. */
	confidence: number;
	/** What each case counts as: its thread, or one it shares an input with; cases of one count as one. */
	threads: Record<string, string>;
	/** Those of its cases picked by name before this version drew them. */
	picked?: string[];
	/** The questions with no verdict, their reader or their check having found nothing on one whole side. */
	silent?: { reading: string; why: string }[];
	/** Which judging of these samples under this rubric it is, from the second on. */
	judging?: number;
	/** The versions tried by then, the original aside. */
	tried: number;
	/** Where it confirms: which look at its cases this was, from 1, and the other experiments that had looked. */
	look?: number;
	lookedIn?: number[];
	/** The questions judged, as they were then. */
	criteria: RubricCriterion[];
	/** The references its checks read, as a fingerprint: others ask for a new comparison. */
	references?: string;
	folder: string;
	pairs: DrawnPair[];
	/** Of a version against itself, the replay a case has left over: none to stand beside, judged by itself (runs-cases-waves#D29). */
	alone?: LeftAlone[];
	files: JudgeFileRecord[];
	/**
	 * The samples that count as the worst there is, no judge asked: their replay failed on the version itself, or a
	 * reader or a check found nothing in it where it did in the one it is paired with.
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
	readTexts: ({ sample: string } & ReadText)[];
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

/**
 * A comparison on the cases its experiment lists now: one whose line was taken out counts nowhere, its pairs and their
 * answers kept for when the line comes back (runs-page, Cases are named).
 */
function onListed(
	comparison: ComparisonRecord,
	isListed: (name: string) => boolean,
): ComparisonRecord {
	const { setup } = comparison;
	// its number is given before it is drawn (`add`)
	if (!setup.pairs) return comparison;
	const dropped = [...setup.pairs, ...(setup.alone ?? [])].filter(
		(each) => !isListed(each.case),
	);
	if (!dropped.length && Object.keys(setup.threads).every(isListed))
		return comparison;
	const samples = new Set(
		dropped.flatMap((each) =>
			"sample" in each ? [each.sample] : [each.a, each.b],
		),
	);
	const isKept = (each: { sample: string }) => !samples.has(each.sample);
	return {
		...comparison,
		setup: {
			...setup,
			pairs: setup.pairs.filter((each) => isListed(each.case)),
			threads: Object.fromEntries(
				Object.entries(setup.threads).filter(([name]) => isListed(name)),
			),
			leftOut: setup.leftOut.filter(isKept),
			...(setup.alone
				? { alone: setup.alone.filter((each) => isListed(each.case)) }
				: {}),
			...(setup.failed ? { failed: setup.failed.filter(isKept) } : {}),
			...(setup.picked ? { picked: setup.picked.filter(isListed) } : {}),
			...(setup.missing
				? {
						missing: setup.missing.flatMap((each) => {
							const cases = each.cases.filter(isListed);
							const short = each.short.filter(isListed);
							const of = Object.keys(setup.threads).filter(isListed).length;
							return cases.length || short.length
								? [{ ...each, cases, short, of }]
								: [];
						}),
					}
				: {}),
		},
	};
}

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
	// kept while the comparisons and their experiments' lists stand: a judge's answer moves none of them
	const comparisonsMark = () =>
		tablesMarkOf(database, ["comparisons", "experiments"]);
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
	const listed = (comparison: ComparisonRecord): ComparisonRecord =>
		onListed(comparison, isListedOf(database, comparison.setup.experiment));
	/** Whether one counts: drawn since its experiment was last started over, which is read once for all of it. */
	const countedOf = (): ((comparison: ComparisonRecord) => boolean) => {
		const setAside = new Map<number, number>();
		return ({ n, setup: { experiment } }) => {
			const last =
				setAside.get(experiment) ??
				startedOverOf(database, experiment)?.comparison ??
				0;
			setAside.set(experiment, last);
			return n > last;
		};
	};
	const drawn = (n: number): ComparisonRecord | undefined =>
		kept(`comparison ${n} as drawn`, () => {
			const row = database
				.query<ComparisonRow, [number]>("SELECT * FROM comparisons WHERE n = ?")
				.get(n);
			return row ? comparisonOf(row) : undefined;
		});
	const numbersOf = (experiment: number): number[] =>
		database
			.query<{ n: number }, [number]>(
				"SELECT n FROM comparisons WHERE experiment = ? ORDER BY n",
			)
			.all(experiment)
			.map(({ n }) => n);
	const comparisonsEver = (experiment: number): ComparisonRecord[] =>
		kept(`comparisons of ${experiment}`, () => {
			const isListed = isListedOf(database, experiment);
			// each as drawn, one at a time: a setup read ahead, or for its draw, is not read from the records twice
			return numbersOf(experiment).flatMap((n) => {
				const comparison = drawn(n);
				return comparison ? [onListed(comparison, isListed)] : [];
			});
		});
	return {
		comparisons: {
			get: (n: number): ComparisonRecord | undefined =>
				kept(`comparison ${n}`, () => {
					const whole = drawn(n);
					return whole && listed(whole);
				}),
			/** As drawn, the cases taken out of the list since among them: what its judge files were written of. */
			drawn,
			/** The numbers of every comparison of an experiment, oldest first, none of them read. */
			numbersOf,
			/** The newest comparisons, newest first: those the judges may still be answering. */
			newest: (most: number): ComparisonRecord[] =>
				kept(`newest comparisons ${most}`, () =>
					database
						.query<ComparisonRow, [number]>(
							"SELECT * FROM comparisons ORDER BY n DESC LIMIT ?",
						)
						.all(most)
						.map(comparisonOf)
						.filter(countedOf())
						.map(listed),
				),
			/** Every comparison that confirms a version, of any experiment, oldest first. */
			confirming: (): ComparisonRecord[] =>
				kept("comparisons that confirm", () =>
					database
						.query<ComparisonRow, []>(
							"SELECT * FROM comparisons WHERE json_extract(setup, '$.isConfirming') ORDER BY n",
						)
						.all()
						.map((row) => listed(comparisonOf(row))),
				),
			/** An experiment's comparisons, oldest first: those that count. */
			of: (experiment: number): ComparisonRecord[] =>
				kept(`comparisons of ${experiment} that count`, () =>
					comparisonsEver(experiment).filter(countedOf()),
				),
			/** Those set aside before any version was tried, too: what a judge said of the same outputs stands. */
			ofEver: comparisonsEver,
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
