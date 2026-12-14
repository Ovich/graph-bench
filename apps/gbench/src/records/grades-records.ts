// The grades a grader attaches (grades#1252): to a run, a call or a try, pass or fail with a one-line why, by a named
// grader. The bench never grades; it stores them and counts. A regrade is a new row; reads take the newest per grader and target.
import type { Database } from "bun:sqlite";
import type { RoundGrades } from "@graph-bench/contracts";

export type GradeTarget =
	| { kind: "run"; graphId: string; run: string }
	| { kind: "call"; graphId: string; run: string; n: number }
	| { kind: "try"; variant: string; n: number };

export interface GradeRecord {
	id: number;
	target: GradeTarget;
	/** The rubric's check it marks; absent for an overall grade. */
	check?: string;
	ok: boolean;
	why: string;
	by: string;
	source?: string;
	/** Filed on a neutral id, the version unknown to the grader. */
	blind?: true;
	/** It replaced the same grader's earlier one. */
	regraded?: true;
	at: string;
}

interface GradeFilter {
	/** A run's own grade and its calls' (with `run`), or the graph's (without). */
	graphId?: string;
	run?: string;
	/** A variant's tries'. */
	variant?: string;
	by?: string;
	/** Only what was filed from `since` to `until`, the newest within it. */
	since?: string;
	until?: string;
}

interface StoredGrade {
	id: number;
	kind: GradeTarget["kind"];
	graph_id: string | null;
	run_name: string | null;
	call_n: number | null;
	variant: string | null;
	n: number | null;
	ok: number;
	why: string;
	by: string;
	source: string | null;
	check_name: string | null;
	blind: number | null;
	regraded: number;
	at: string;
}

const targetOf = (row: StoredGrade): GradeTarget =>
	row.kind === "try"
		? { kind: "try", variant: row.variant ?? "", n: row.n ?? 0 }
		: row.kind === "call"
			? {
					kind: "call",
					graphId: row.graph_id ?? "",
					run: row.run_name ?? "",
					n: row.call_n ?? 0,
				}
			: { kind: "run", graphId: row.graph_id ?? "", run: row.run_name ?? "" };

const gradeOf = (row: StoredGrade): GradeRecord => ({
	id: row.id,
	target: targetOf(row),
	...(row.check_name ? { check: row.check_name } : {}),
	ok: row.ok === 1,
	why: row.why,
	by: row.by,
	...(row.source ? { source: row.source } : {}),
	...(row.blind ? { blind: true } : {}),
	...(row.regraded ? { regraded: true } : {}),
	at: row.at,
});

/** Every row the filter selects, oldest first; which one is the newest is decided in code (`newestPerMark`). */
const FILTERED = `SELECT * FROM grades WHERE (?1 IS NULL OR graph_id = ?1) AND (?2 IS NULL OR run_name = ?2)
	AND (?3 IS NULL OR variant = ?3) AND (?4 IS NULL OR by = ?4) AND (?5 IS NULL OR at >= ?5) AND (?6 IS NULL OR at <= ?6)
	ORDER BY id`;
/** The same for one variant, its condition plain: SQLite uses no index for `?3 IS NULL OR …`. */
const OF_VARIANT = FILTERED.replace(
	"(?3 IS NULL OR variant = ?3)",
	"variant = ?3",
);

const markKey = (row: StoredGrade): string =>
	[
		row.by,
		row.kind,
		row.check_name,
		row.graph_id,
		row.run_name,
		row.call_n,
		row.variant,
		row.n,
	].join("\u0000");

/** The newest row per (grader, target, check), marked `regraded` when more than one was held; in order of id. */
function newestPerMark(rows: StoredGrade[]): StoredGrade[] {
	const held = new Map<string, { newest: StoredGrade; count: number }>();
	for (const row of rows) {
		const key = markKey(row);
		held.set(key, { newest: row, count: (held.get(key)?.count ?? 0) + 1 });
	}
	return [...held.values()]
		.map(({ newest, count }) => ({ ...newest, regraded: count > 1 ? 1 : 0 }))
		.sort((left, right) => left.id - right.id);
}

export function gradesOf(database: Database, now: () => string) {
	return {
		add(grade: Omit<GradeRecord, "id" | "at" | "regraded">): GradeRecord {
			const t = grade.target;
			const at = now();
			const id = Number(
				database
					.query(
						`INSERT INTO grades (kind, graph_id, run_name, call_n, variant, n, ok, why, by, source, check_name, blind, at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					)
					.run(
						t.kind,
						t.kind === "try" ? null : t.graphId,
						t.kind === "try" ? null : t.run,
						t.kind === "call" ? t.n : null,
						t.kind === "try" ? t.variant : null,
						t.kind === "try" ? t.n : null,
						grade.ok ? 1 : 0,
						grade.why,
						grade.by,
						grade.source ?? null,
						grade.check ?? null,
						grade.blind ? 1 : null,
						at,
					).lastInsertRowid,
			);
			return { ...grade, id, at };
		},
		list(filter: GradeFilter): GradeRecord[] {
			const rows = database
				.query<StoredGrade, (string | null)[]>(
					filter.variant === undefined ? FILTERED : OF_VARIANT,
				)
				.all(
					filter.graphId ?? null,
					filter.run ?? null,
					filter.variant ?? null,
					filter.by ?? null,
					filter.since ?? null,
					filter.until ?? null,
				);
			return newestPerMark(rows).map(gradeOf);
		},
	};
}

type Graded = Pick<GradeRecord, "ok" | "why" | "by" | "target" | "check">;

/** One grade as a line (grades#1252 §4.1): `grade: [<check> ]pass "<why>" (by <grader>)`. */
export const gradeLine = (grade: Graded): string =>
	`grade: ${grade.check ? `${grade.check} ` : ""}${grade.ok ? "pass" : "fail"} "${grade.why}" (by ${grade.by})`;

/** The grades of one call (`n`) or one try (`n`, with `variant`) of a list. */
export const gradesOfTarget = (
	grades: Graded[],
	kind: "run" | "call" | "try",
	n?: number,
): Graded[] =>
	grades.filter(
		(grade) =>
			grade.target.kind === kind &&
			(n === undefined || ("n" in grade.target && grade.target.n === n)),
	);

const graderAndCheck = (grade: Graded) =>
	`${grade.by}\u0000${grade.check ?? ""}`;

/** Per grader and check, its passes and fails: `grades: 3 pass · 1 fail (by ids)`. */
export function gradeCountLines(grades: Graded[]): string[] {
	return [...Map.groupBy(grades, graderAndCheck).values()].map((held) => {
		const [first] = held;
		const pass = held.filter((grade) => grade.ok).length;
		return `grades: ${first?.check ? `${first.check} ` : ""}${pass} pass · ${held.length - pass} fail (by ${first?.by})`;
	});
}

/** A round's try grades per grader and check, newest per target, over that round's try `n`s only (exp-reading-3#1253). */
export function roundGradeCounts(
	grades: GradeRecord[],
	tryNs: Set<number>,
	isIndependent: (grade: GradeRecord) => boolean,
): RoundGrades[] {
	const held = grades.filter(
		(grade) =>
			grade.target.kind === "try" &&
			"n" in grade.target &&
			tryNs.has(grade.target.n),
	);
	return [...Map.groupBy(held, graderAndCheck).values()].map((each) => {
		const regraded = each.filter((grade) => grade.regraded).length;
		return {
			by: each[0]?.by ?? "",
			...(each[0]?.check ? { check: each[0].check } : {}),
			pass: each.filter((grade) => grade.ok).length,
			graded: each.length,
			...(each.some(isIndependent) ? { independent: true } : {}),
			...(regraded ? { regraded } : {}),
		};
	});
}

/** One grader's count on a round: `grades: 4 pass / 5 graded (by grade-ids)`. */
export const roundGradeLine = (c: RoundGrades): string =>
	`grades: ${c.check ? `${c.check} ` : ""}${c.pass} pass / ${c.graded} graded (by ${c.by}${c.regraded ? `, ${c.regraded} judged again` : ""})`;
