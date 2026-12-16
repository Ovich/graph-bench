// A project's experiments in the records (experiments#D13): experiments, their events, their verdicts.
// The spend is never stored, always summed from the tries (experiments#D14). What an experiment does is `experiment/`'s; this is only its rows.
import type { Database } from "bun:sqlite";
import type {
	ExperimentActor,
	ExperimentEventKind,
	ExperimentStoredState,
	Mandate,
	MandateRubric,
	VerdictKind,
	VerdictState,
	VersionJudgment,
} from "@graph-bench/contracts";
import { keptUntilWrite } from "./kept-readings";

export interface ExperimentRecord {
	/** `n` of `exp:<n>`, numbered 1, 2… in the project (experiments#D35 (9)). */
	id: number;
	question: string;
	mandate: Mandate;
	/** Its rubrics, numbered from 1 as comparisons name them, the one in force last; in a draft, the one to agree. */
	rubrics: MandateRubric[];
	/** One the agent proposes: nothing of it holds before the human's yes. */
	rubricProposed?: MandateRubric;
	state: ExperimentStoredState;
	opened: string;
	agreedWords?: string;
	agreedAt?: string;
	ended?: string;
	/** The page's pause flag (experiments#D5). */
	paused: boolean;
}

export interface ExperimentEventRecord {
	seq: number;
	experiment: number;
	kind: ExperimentEventKind;
	text?: string;
	by: ExperimentActor;
	round?: number;
	at: string;
}

export interface VerdictRecord {
	seq: number;
	experiment: number;
	variant: string;
	kind: VerdictKind;
	what: string;
	/** The next move it proposes (`verdict --then`). */
	nextMove?: string;
	/** What the agent had proposed, when the human decided otherwise. */
	proposed?: VerdictKind;
	/** "agent", or a peer's name. */
	by: "agent" | { peer: string };
	agreedWords?: string;
	state: VerdictState;
	at: string;
	/** Absent before it was asked, and on an ask or an opinion. */
	restsOn?: VersionJudgment;
	/** The version's newest finished comparison when it was filed. */
	comparison?: number;
}

type ExperimentChange = Partial<
	Pick<
		ExperimentRecord,
		| "mandate"
		| "rubrics"
		| "rubricProposed"
		| "state"
		| "agreedWords"
		| "agreedAt"
		| "ended"
		| "paused"
	>
>;
type VerdictChange = Partial<
	Pick<VerdictRecord, "state" | "agreedWords" | "what">
>;

type Stored = string | number | null;
type Row = Record<string, Stored>;

const orUndefined = <T>(value: T | null): T | undefined =>
	value === null ? undefined : value;
const actorOf = (text: string): ExperimentActor =>
	text === "agent" || text === "page" ? text : { peer: text.slice(5) };
const storedActor = (actor: ExperimentActor): string =>
	typeof actor === "string" ? actor : `peer:${actor.peer}`;

const experimentOf = (row: Row): ExperimentRecord => ({
	id: row.id as number,
	question: row.question as string,
	mandate: JSON.parse(row.mandate as string) as Mandate,
	rubrics: JSON.parse(
		(row.rubrics as string | null) ?? "[]",
	) as MandateRubric[],
	...(row.rubric_proposed
		? {
				rubricProposed: JSON.parse(
					row.rubric_proposed as string,
				) as MandateRubric,
			}
		: {}),
	state: row.state as ExperimentStoredState,
	opened: row.opened as string,
	agreedWords: orUndefined(row.agreed_words as string | null),
	agreedAt: orUndefined(row.agreed_at as string | null),
	ended: orUndefined(row.ended as string | null),
	paused: row.paused === 1,
});

const eventOf = (row: Row): ExperimentEventRecord => ({
	seq: row.seq as number,
	experiment: row.experiment as number,
	kind: row.kind as ExperimentEventKind,
	text: orUndefined(row.text as string | null),
	by: actorOf(row.by as string),
	round: orUndefined(row.round as number | null),
	at: row.at as string,
});

const verdictOf = (row: Row): VerdictRecord => ({
	seq: row.seq as number,
	experiment: row.experiment as number,
	variant: row.variant as string,
	kind: row.kind as VerdictKind,
	what: row.what as string,
	nextMove: orUndefined(row.next_move as string | null),
	proposed: orUndefined(row.proposed as VerdictKind | null),
	by: actorOf(row.by as string) as VerdictRecord["by"],
	agreedWords: orUndefined(row.agreed_words as string | null),
	state: row.state as VerdictState,
	at: row.at as string,
	restsOn: row.rests_on
		? (JSON.parse(String(row.rests_on)) as VersionJudgment)
		: undefined,
	comparison: orUndefined(row.comparison as number | null),
});

const experimentColumns: Record<keyof ExperimentChange, string> = {
	mandate: "mandate",
	rubrics: "rubrics",
	rubricProposed: "rubric_proposed",
	state: "state",
	agreedWords: "agreed_words",
	agreedAt: "agreed_at",
	ended: "ended",
	paused: "paused",
};

function storedExperimentValue(
	field: keyof ExperimentChange,
	change: ExperimentChange,
): Stored {
	if (field === "mandate" || field === "rubrics")
		return JSON.stringify(change[field]);
	if (field === "rubricProposed")
		return change.rubricProposed ? JSON.stringify(change.rubricProposed) : null;
	if (field === "paused") return change.paused ? 1 : 0;
	return (change[field] as string | undefined) ?? null;
}

export function experimentReadsOf(database: Database) {
	// CROSS JOIN: the experiments first, then each one's tries by their index, never every try; what is being sent is in no
	// sum, and what failed but was probably billed is there by estimate
	const spendWhere = (where: string, value: Stored) =>
		keptUntilWrite(
			database,
			`spend ${where} ${value}`,
			() =>
				database
					.query<
						{
							spent: number;
							byEstimate: number;
							estimated: number;
							unpriced: number;
						},
						[Stored]
					>(
						`SELECT TOTAL(t.cost) AS spent, TOTAL(t.cost * t.cost_estimated) AS byEstimate, COUNT(t.cost_estimated) AS estimated,
						COUNT(CASE WHEN t.status = 'answered' AND t.cost IS NULL THEN 1 END) AS unpriced
						FROM experiments e CROSS JOIN tries t ON t.experiment = e.id WHERE t.status != 'sending' AND ${where}`,
					)
					.get(value) ?? { spent: 0, byEstimate: 0, estimated: 0, unpriced: 0 },
		);
	return {
		experiments: {
			get: (id: number): ExperimentRecord | undefined => {
				const row = database
					.query<Row, [number]>("SELECT * FROM experiments WHERE id = ?")
					.get(id);
				return row ? experimentOf(row) : undefined;
			},
			/** The one running (`@exp`, experiments#D11), else the draft, if any. */
			current: (): ExperimentRecord | undefined => {
				const row = database
					.query<Row, []>(
						"SELECT * FROM experiments WHERE state != 'ended' ORDER BY state = 'draft', id DESC LIMIT 1",
					)
					.get();
				return row ? experimentOf(row) : undefined;
			},
			/** The draft, if any: one at a time, beside the one running. */
			draft: (): ExperimentRecord | undefined => {
				const row = database
					.query<Row, []>(
						"SELECT * FROM experiments WHERE state = 'draft' ORDER BY id DESC LIMIT 1",
					)
					.get();
				return row ? experimentOf(row) : undefined;
			},
			/** The last ended one, for `--asked`/`--answer` after `--end` (experiments#D11). */
			lastEnded: (): ExperimentRecord | undefined => {
				const row = database
					.query<Row, []>(
						"SELECT * FROM experiments WHERE state = 'ended' ORDER BY id DESC LIMIT 1",
					)
					.get();
				return row ? experimentOf(row) : undefined;
			},
			/** Newest first. */
			list: (): ExperimentRecord[] =>
				database
					.query<Row, []>("SELECT * FROM experiments ORDER BY id DESC")
					.all()
					.map(experimentOf),
			/** The experiment's own spend, its tries' costs summed (experiments#D14). */
			spendOf: (id: number): number => spendWhere("e.id = ?", id).spent,
			/** The question's spend across every experiment with the same question, trimmed (experiments#D14). */
			questionSpendOf: (question: string): number =>
				spendWhere("TRIM(e.question) = ?", question.trim()).spent,
			/** How much of it is by estimate, and on how many tries. */
			estimatedSpendOf: (question: string) =>
				spendWhere("TRIM(e.question) = ?", question.trim()),
		},
		experimentEvents: {
			/** Oldest first. */
			of: (experiment: number): ExperimentEventRecord[] =>
				database
					.query<Row, [number]>(
						"SELECT * FROM experiment_events WHERE experiment = ? ORDER BY seq",
					)
					.all(experiment)
					.map(eventOf),
		},
		verdicts: {
			/** Oldest first. */
			of: (experiment: number): VerdictRecord[] =>
				database
					.query<Row, [number]>(
						"SELECT * FROM verdicts WHERE experiment = ? ORDER BY seq",
					)
					.all(experiment)
					.map(verdictOf),
			/** Oldest first. */
			ofVariant: (variant: string): VerdictRecord[] =>
				database
					.query<Row, [string]>(
						"SELECT * FROM verdicts WHERE variant = ? ORDER BY seq",
					)
					.all(variant)
					.map(verdictOf),
		},
	};
}

export function experimentWritesOf(database: Database, now: () => string) {
	const reads = experimentReadsOf(database);
	return {
		experiments: {
			...reads.experiments,
			/** A draft; its id, the next `n`. */
			open: (opening: {
				question: string;
				mandate: Mandate;
				rubrics?: MandateRubric[];
			}): number =>
				Number(
					database.run(
						"INSERT INTO experiments (question, mandate, rubrics, state, opened, paused) VALUES (?, ?, ?, 'draft', ?, 0)",
						[
							opening.question,
							JSON.stringify(opening.mandate),
							JSON.stringify(opening.rubrics ?? []),
							now(),
						],
					).lastInsertRowid,
				),
			/**
			 * The versions' numbers, by key: each key not seen before takes the next one, in the order given, and keeps it,
			 * whatever is sent again or purged after.
			 */
			numbered: (id: number, keys: string[]): ReadonlyMap<string, number> => {
				const held = new Map(
					database
						.query<{ key: string; n: number }, [number]>(
							"SELECT key, n FROM experiment_versions WHERE experiment = ? ORDER BY n",
						)
						.all(id)
						.map(({ key, n }) => [key, n]),
				);
				for (const key of keys.filter((each) => !held.has(each))) {
					const n = held.size + 1;
					database.run("INSERT INTO experiment_versions VALUES (?, ?, ?)", [
						id,
						n,
						key,
					]);
					held.set(key, n);
				}
				return held;
			},
			update: (id: number, change: ExperimentChange) => {
				const fields = (
					Object.keys(change) as (keyof ExperimentChange)[]
				).filter((field) => field in experimentColumns);
				if (fields.length === 0) return;
				database.run(
					`UPDATE experiments SET ${fields.map((field) => `${experimentColumns[field]} = ?`).join(", ")} WHERE id = ?`,
					[...fields.map((field) => storedExperimentValue(field, change)), id],
				);
			},
		},
		experimentEvents: {
			...reads.experimentEvents,
			add: (event: Omit<ExperimentEventRecord, "seq" | "at">): number =>
				Number(
					database.run(
						"INSERT INTO experiment_events (experiment, kind, text, by, round, at) VALUES (?, ?, ?, ?, ?, ?)",
						[
							event.experiment,
							event.kind,
							event.text ?? null,
							storedActor(event.by),
							event.round ?? null,
							now(),
						],
					).lastInsertRowid,
				),
		},
		verdicts: {
			...reads.verdicts,
			add: (verdict: Omit<VerdictRecord, "seq" | "at">): number =>
				Number(
					database.run(
						"INSERT INTO verdicts (experiment, variant, kind, what, next_move, proposed, by, agreed_words, state, at, rests_on, comparison) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
						[
							verdict.experiment,
							verdict.variant,
							verdict.kind,
							verdict.what,
							verdict.nextMove ?? null,
							verdict.proposed ?? null,
							storedActor(verdict.by),
							verdict.agreedWords ?? null,
							verdict.state,
							now(),
							verdict.restsOn ? JSON.stringify(verdict.restsOn) : null,
							verdict.comparison ?? null,
						],
					).lastInsertRowid,
				),
			update: (seq: number, change: VerdictChange) => {
				if (change.state !== undefined)
					database.run("UPDATE verdicts SET state = ? WHERE seq = ?", [
						change.state,
						seq,
					]);
				if (change.what !== undefined)
					database.run("UPDATE verdicts SET what = ? WHERE seq = ?", [
						change.what,
						seq,
					]);
				// experiments#D20 (v1-F3): the human's yes is stamped with its own time
				if (change.agreedWords !== undefined)
					database.run(
						"UPDATE verdicts SET agreed_words = ?, at = ? WHERE seq = ?",
						[change.agreedWords, now(), seq],
					);
			},
		},
	};
}
