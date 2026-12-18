// The comparisons of versions and their pairs (the compare spec): what was set up, and what the judges picked. What the
// picks come to is worked out where it is read, never stored.
import type { Database } from "bun:sqlite";
import type {
	CaseFacts,
	Comparison,
	Criterion,
	CriterionEvidence,
	Finding,
	Side,
} from "@graph-bench/contracts";
import { keptUntilWrite } from "./kept-readings";

/** What a comparison was started with. */
export interface ComparisonSetup
	extends Pick<
		Comparison,
		| "kind"
		| "fresh"
		| "choseBy"
		| "again"
		| "casesShared"
		| "replies"
		| "failed"
		| "leftOut"
		| "messagesLeftOut"
		| "lastPickAt"
	> {
	criteria: Criterion[];
	/** Each criterion's dedicated judge files, in order: a criterion graded by a judge of its own, each reply alone. */
	single?: SingleGraderFiles[];
	/** The rubric's scripts the bench ran on every pair as it drew them: which, its file's hash, and what reply it read. */
	scripts?: RanScript[];
	/** The project's own instructions to the judge: their name, `coach@3f2a`. */
	judge?: string;
	/** Too many sends failed on one side. */
	isShort: boolean;
	/** By case. */
	facts: Record<string, CaseFacts>;
	/** A `--fresh` one: the shared cases with answers none of the two's earlier comparisons had read. */
	freshCases?: string[];
	/** `--import`: the file's name by its text, the judge, blind or not. */
	imported?: { file: string; judge: string; blind: boolean };
	/** `--sources`: the folder, as given; a `--fresh` one after it reads it too. */
	sources?: string;
	/** The judges' files, in order: the pair at `file` 1 is in the first. */
	files: string[];
	/** `Rubric.n`, and what its judges are told beside the criteria: a rubric that changes meanwhile changes neither. */
	rubric?: number;
	instructions?: string;
	/** Its standing on version `a`'s targets, kept as it ended (criterion-verdicts#D3): the gate's word, never shown. */
	found?: Finding;
	/** Each criterion's evidence, kept as it ended: what a keep's confirmation records. */
	evidence?: CriterionEvidence[];
	/** The same in one line, the targets first, as it ended: what a refusal that rests on it cites. */
	evidenceLine?: string;
	/** Too many sends failed, or pairs ended without a pick, for any verdict. */
	isVoid?: true;
	/**
	 * A self-check, as it ended: whether the judges favoured no side and picked the same both ways round, and each single
	 * grader graded the same replies again alike; `unmeasured` when a part could not be measured, never a failure.
	 */
	selfCheck?: "passed" | "failed" | "unmeasured";
	/** Why it ended so, in one line: what failed or could not be measured, and what to do. */
	selfCheckWhy?: string;
	/** A self-check's single graders, each reply graded twice by fresh judges: how alike the two gradings are. */
	retest?: RetestAgreement[];
	/** A look because most cases had one answer of a version. */
	isThin?: true;
	/** Pairs with no usable pick went to a fresh judge once. */
	askedAgain?: true;
	/** By a reply's address, its translation for the human. */
	translations?: Record<string, string>;
}

export interface ComparisonRecord {
	id: number;
	experiment: number;
	/** Versions' keys. */
	a: string;
	b: string;
	at: string;
	ended?: string;
	setup: ComparisonSetup;
}

export interface PairSide {
	variant: string;
	n: number;
	/** As the judge read it. */
	text: string;
}

export interface PairRecord {
	n: number;
	/** What the judge calls it; another for each order. */
	blindId: string;
	case: string;
	a: PairSide;
	b: PairSide;
	/** The side shown first. */
	first: Side;
	/** Its file's place from 1; absent for a pair no judge has to read. */
	file?: number;
	/** By criterion, the pairwise judge's pick for a side and its reason (criterion-verdicts#D2). */
	criteria?: Record<string, { pick: Side | "tie"; why?: string }>;
	/** Its judge wrote another pick for it too. */
	twice?: true;
	grades?: Record<Side, Record<string, number>>;
	/** What each criterion's dedicated judge said of each side, by criterion. */
	single?: Record<Side, Record<string, SingleGrade>>;
	/** What the bench's scripts found on each side, by check; null where one could not run (nothing it reads). */
	checks?: Record<Side, Record<string, CheckMark | null>>;
}

/** A judge has answered on it, or the replies settled it: a pick on its criteria. */
export const isJudged = (pair: Pick<PairRecord, "criteria">): boolean =>
	pair.criteria !== undefined;

/** A criterion's dedicated judges: their files, each a share of the comparison's replies. */
export interface SingleGraderFiles {
	criterion: string;
	files: string[];
	/** A self-check's second grading of the same replies by fresh judges: read against the first, never as grades. */
	retest?: true;
}

/** A criterion's test–retest in a self-check: replies graded both times, how many alike and within one, the widest gap. */
export interface RetestAgreement {
	criterion: string;
	of: number;
	exact: number;
	withinOne: number;
	widest: number;
}

/** What a criterion's dedicated judge said of one reply: its grade, and what it flagged. */
export interface SingleGrade {
	grade: number;
	flags?: { text: string; why: string }[];
}

/** One script's answer on one reply. */
export interface CheckMark {
	pass: boolean;
	why?: string;
}

/** A script as a comparison ran it. */
export interface RanScript {
	name: string;
	/** As the rubric names it: `words 45-65`, `career-years`. */
	script: string;
	/** Of its file; a built-in's is `built-in`. */
	hash: string;
	/** The reply as the judges read it (`--replies`), or as the model wrote it. */
	reads: "replies" | "raw";
	guardrail?: true;
	threshold?: { share: number };
}

interface Row {
	id: number;
	experiment: number;
	a: string;
	b: string;
	at: string;
	ended: string | null;
	setup: string;
}
const comparisonOf = ({ ended, setup, ...row }: Row): ComparisonRecord => ({
	...row,
	...(ended ? { ended } : {}),
	setup: setupOf(JSON.parse(setup)),
});

/** Records of before name a self-check `same`: read in today's words. */
function setupOf({ kind, ...setup }: ComparisonSetup): ComparisonSetup {
	return { ...setup, kind: (kind as string) === "same" ? "selfCheck" : kind };
}

export const comparisonReadsOf = (database: Database) => ({
	comparisons: {
		get: (id: number): ComparisonRecord | undefined => {
			const row = database
				.query<Row, [number]>("SELECT * FROM comparisons WHERE id = ?")
				.get(id);
			return row ? comparisonOf(row) : undefined;
		},
		/** Oldest first. */
		/** Read once between two writes: one answer asks for them once a version, and their facts are long. */
		of: (experiment: number): readonly ComparisonRecord[] =>
			keptUntilWrite(database, `comparisons of ${experiment}`, () =>
				database
					.query<Row, [number]>(
						"SELECT * FROM comparisons WHERE experiment = ? ORDER BY id",
					)
					.all(experiment)
					.map(comparisonOf),
			),
		pairsOf: (id: number): PairRecord[] =>
			database
				.query<{ pair: string }, [number]>(
					"SELECT pair FROM comparison_pairs WHERE comparison = ? ORDER BY n",
				)
				.all(id)
				.map(({ pair }) => JSON.parse(pair) as PairRecord),
		/** By a try's address, the comparisons that read its reply, oldest first. */
		readBy: (): ReadonlyMap<string, number[]> =>
			keptUntilWrite(database, "read by", () => {
				const read = new Map<string, number[]>();
				for (const { id, address } of database
					.query<{ id: number; address: string }, []>(
						`SELECT DISTINCT comparison AS id, 'v:' || json_extract(pair, side.path || '.variant') || '/t:' || json_extract(pair, side.path || '.n') AS address
						FROM comparison_pairs, (SELECT '$.a' AS path UNION SELECT '$.b') AS side ORDER BY comparison`,
					)
					.all())
					read.set(address, [...(read.get(address) ?? []), id]);
				return read;
			}),
	},
});

export function comparisonWritesOf(database: Database, now: () => string) {
	const keep = (id: number, pairs: PairRecord[], setup?: ComparisonSetup) => {
		for (const pair of pairs)
			database.run("INSERT OR REPLACE INTO comparison_pairs VALUES (?, ?, ?)", [
				id,
				pair.n,
				JSON.stringify(pair),
			]);
		if (setup)
			database.run("UPDATE comparisons SET setup = ? WHERE id = ?", [
				JSON.stringify(setup),
				id,
			]);
	};
	return {
		comparisons: {
			...comparisonReadsOf(database).comparisons,
			/** With its pairs, whole or not at all; `setupOf` is told the number it got. */
			add: (
				made: Pick<ComparisonRecord, "experiment" | "a" | "b">,
				pairs: PairRecord[],
				setupOf: (id: number) => ComparisonSetup,
			): number =>
				database.transaction(() => {
					const id = Number(
						database.run(
							"INSERT INTO comparisons (experiment, a, b, at, setup) VALUES (?, ?, ?, ?, '{}')",
							[made.experiment, made.a, made.b, now()],
						).lastInsertRowid,
					);
					keep(id, pairs, setupOf(id));
					return id;
				})(),
			/** One no judge has picked on yet, drawn again under its own number: its pairs and setup replaced whole. */
			rebuild: (
				id: number,
				pairs: PairRecord[],
				setup: ComparisonSetup,
			): void =>
				database.transaction(() => {
					database.run("DELETE FROM comparison_pairs WHERE comparison = ?", [
						id,
					]);
					keep(id, pairs, setup);
				})(),
			/** What the judges said, and what became of the comparison with it. */
			pick: (
				id: number,
				picked: PairRecord[],
				change: {
					setup?: ComparisonSetup;
					isEnded?: boolean;
					isReopened?: boolean;
				},
			): void =>
				database.transaction(() => {
					keep(id, picked, change.setup);
					if (change.isReopened)
						database.run("UPDATE comparisons SET ended = NULL WHERE id = ?", [
							id,
						]);
					if (change.isEnded)
						database.run("UPDATE comparisons SET ended = ? WHERE id = ?", [
							now(),
							id,
						]);
				})(),
		},
	};
}
