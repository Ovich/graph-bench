// Experiments as heavy as a project's own after months, in seconds: one made by its verbs and judged, then its rows copied
// under other numbers, its comparisons several waves each and every text in them long. Written beside the records' own
// connection, so each copy moves the marks a write moves.
import { Database } from "bun:sqlite";
import { basename, join } from "node:path";
import { LINE_MARKS } from "../records";
import { type Shop, shopWith } from "./shop.fixture";

export interface HeavyShape {
	/** How many were compared, the first with a version stopped early, the last one open; beside them one more is, its original alone replayed and no comparison drawn. */
	experiments: number;
	conversations: number;
	/** How many versions each has beside the original. */
	versions: number;
	/** How many comparisons each version has, one a wave. */
	waves: number;
	/** How long each output is, and each text its judges read, in characters. */
	outputSize: number;
	/** How long each text of a recorded run is, its cases' input among them, in characters. */
	runTextSize: number;
	/** How many judge files were ever handed out; one of each comparison's came back with no answer and was given up. */
	handedOut: number;
}

/** Long ago and as often as a file is: no judge is asked of it again. */
const GIVEN_UP = { at: 1, times: 3 };

type Row = Record<string, string | number | null>;
type JudgeFile = { path: string; answers: string };

const rowsOf = (database: Database, table: string, where: string): Row[] =>
	database.query<Row, []>(`SELECT * FROM ${table} WHERE ${where}`).all();

function insertInto(database: Database, table: string, rows: readonly Row[]) {
	const [first] = rows;
	if (!first) return;
	const columns = Object.keys(first);
	const insert = database.prepare(
		`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
	);
	for (const row of rows)
		insert.run(...columns.map((column) => row[column] ?? null));
}

/** A row's texts with experiment 1 said as `n`. */
const saidOf = (row: Row, n: number): Row =>
	Object.fromEntries(
		Object.entries(row).map(([column, value]) => [
			column,
			typeof value === "string"
				? value.replaceAll("exp:1/", `exp:${n}/`)
				: value,
		]),
	);

export async function shopWithHeavyExperiments({
	experiments,
	conversations,
	versions,
	waves,
	outputSize,
	runTextSize,
	handedOut,
}: HeavyShape): Promise<Shop> {
	const shop = shopWith({ conversations });
	const cases = { cases: String(conversations) };
	await shop.start();
	for (let version = 0; version < versions; version++)
		await shop.judged(
			shop.tryIt(
				shop.worktree(`v${version}`, `Monday it comes, ${version} thanks`),
				cases,
			),
		);
	const longer = (text: string, size: number) => text.padEnd(size, ` ${text}`);
	const long = (text: string) => longer(text, outputSize);

	const database = new Database(
		join(shop.records.project.recordsFolder, "records.sqlite"),
	);
	database.run("PRAGMA busy_timeout = 10000");
	database.transaction(() => {
		const padded = (row: Row): Row => {
			const setup = JSON.parse(String(row.setup));
			for (const read of setup.readTexts ?? []) read.text = long(read.text);
			return { ...row, setup: JSON.stringify(setup) };
		};
		const [experiment] = rowsOf(database, "experiments", "n = 1") as [Row];
		const held = rowsOf(database, "experiment_samples", "experiment = 1");
		const samples = rowsOf(database, "samples", "id LIKE 'exp:1/%'").map(
			(row): Row => ({
				...row,
				nodes: JSON.stringify(
					JSON.parse(String(row.nodes)).map((each: { output: unknown }) => ({
						...each,
						output: long(JSON.stringify(each.output)),
					})),
				),
			}),
		);
		const calls = rowsOf(database, "sample_calls", "sample_id LIKE 'exp:1/%'");
		const comparisons = rowsOf(database, "comparisons", "experiment = 1").map(
			padded,
		);
		const answersOf = new Map(
			comparisons.map(({ n }) => [
				n,
				rowsOf(database, "judgements", `comparison = ${n}`),
			]),
		);
		const filesOf = (row: Row): JudgeFile[] =>
			JSON.parse(String(row.setup)).files;
		for (const row of comparisons) {
			const unanswered = basename(filesOf(row).at(-1)?.answers ?? "");
			answersOf.set(
				row.n,
				(answersOf.get(row.n) ?? []).filter(
					(each) => each.from_file !== unanswered,
				),
			);
			database.run(
				"DELETE FROM judgements WHERE comparison = ? AND from_file = ?",
				[row.n as number, unanswered ?? ""],
			);
		}
		const handed = comparisons.flatMap((row) =>
			filesOf(row).map(({ path }) => path),
		);
		let newest = Math.max(...comparisons.map(({ n }) => Number(n)));
		const compared = (row: Row, of: number) => {
			newest++;
			const numbered = (each: Row): Row =>
				Object.fromEntries(
					Object.entries(saidOf(each, of)).map(([column, value]) => [
						column,
						typeof value === "string"
							? value
									.replaceAll(`compare-${row.n}`, `compare-${newest}`)
									.replace('"experiment":1,', `"experiment":${of},`)
							: value,
					]),
				);
			const drawn = { ...numbered(row), n: newest, experiment: of };
			insertInto(database, "comparisons", [drawn]);
			handed.push(...filesOf(drawn).map(({ path }) => path));
			insertInto(
				database,
				"judgements",
				(answersOf.get(row.n as number) ?? []).map((each) => ({
					...numbered(each),
					comparison: newest,
				})),
			);
		};
		for (const { id, nodes } of samples)
			database.run("UPDATE samples SET nodes = ? WHERE id = ?", [
				nodes as string,
				id as string,
			]);
		for (const { n, setup } of comparisons)
			database.run("UPDATE comparisons SET setup = ? WHERE n = ?", [
				setup as string,
				n as number,
			]);
		for (let n = 1; n <= experiments; n++) {
			const isOpen = n === experiments;
			const state = isOpen
				? { state: "running", ended: null }
				: { state: "ended", ended: experiment.opened as string };
			if (n === 1)
				database.run(
					"UPDATE experiments SET state = ?, ended = ? WHERE n = 1",
					[state.state, state.ended],
				);
			else {
				insertInto(database, "experiments", [
					{ ...saidOf(experiment, n), n, ...state },
				]);
				insertInto(
					database,
					"samples",
					samples.map((row) => saidOf(row, n)),
				);
				insertInto(
					database,
					"sample_calls",
					calls.map((row) => saidOf(row, n)),
				);
				insertInto(
					database,
					"experiment_samples",
					held.map((row) => ({ ...saidOf(row, n), experiment: n })),
				);
			}
			for (let wave = n === 1 ? 1 : 0; wave < waves; wave++)
				for (const row of comparisons) compared(row, n);
		}

		const {
			versions: tried,
			asked,
			...setup
		} = JSON.parse(String(experiment.setup));
		const last = tried.at(-1);
		const { [last]: askedOfLast, ...askedOfOthers } = asked;
		database.run("UPDATE experiments SET setup = ? WHERE n = 1", [
			JSON.stringify({
				...setup,
				versions: tried.slice(0, -1),
				asked: askedOfOthers,
				numbered: tried,
				stopped: { [last]: askedOfLast },
			}),
		]);

		const alone = experiments + 1;
		const ofOriginal = (row: Row) =>
			String(row.id ?? row.sample_id).includes("/original/");
		insertInto(database, "experiments", [
			{
				...experiment,
				n: alone,
				setup: JSON.stringify({
					...setup,
					versions: ["original"],
					asked: { original: asked.original },
				}),
				state: "running",
				ended: null,
			},
		]);
		for (const [table, rows] of [
			["samples", samples],
			["sample_calls", calls],
		] as const)
			insertInto(
				database,
				table,
				rows.filter(ofOriginal).map((row) => saidOf(row, alone)),
			);
		insertInto(
			database,
			"experiment_samples",
			held
				.filter(ofOriginal)
				.map((row) => ({ ...saidOf(row, alone), experiment: alone })),
		);

		for (const { hash, value } of rowsOf(database, "state_blobs", "true"))
			database.run("UPDATE state_blobs SET value = ? WHERE hash = ?", [
				JSON.stringify(longer(JSON.parse(String(value)), runTextSize)),
				hash as string,
			]);
		for (const { name, input } of rowsOf(database, "cases", "true")) {
			const { topic } = JSON.parse(String(input));
			database.run("UPDATE cases SET input = ? WHERE name = ?", [
				JSON.stringify({ topic: longer(topic, runTextSize) }),
				name as string,
			]);
		}
		// the files of months before, of comparisons gone since
		for (let of = newest + 1; handed.length < handedOut; of++)
			handed.push(
				...comparisons.flatMap((row) =>
					filesOf(row).map(({ path }) =>
						path.replace(`compare-${row.n}`, `compare-${of}`),
					),
				),
			);
		database.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", [
			LINE_MARKS.handedOut,
			JSON.stringify(handed.map((path) => [path, GIVEN_UP])),
		]);
	})();
	database.close();
	return shop;
}
