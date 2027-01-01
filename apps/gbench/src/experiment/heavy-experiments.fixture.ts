// Experiments as heavy as a project's own after months, in seconds: one made by its verbs and judged, then its rows copied
// under other numbers, its comparisons several waves each and every text in them long. Written beside the records' own
// connection, so each copy moves the marks a write moves.
import { Database } from "bun:sqlite";
import { join } from "node:path";
import { type Shop, shopWith } from "./shop.fixture";

export interface HeavyShape {
	/** How many experiments there are in all, the last one open. */
	experiments: number;
	conversations: number;
	/** How many versions each has beside the original. */
	versions: number;
	/** How many comparisons each version has, one a wave. */
	waves: number;
	/** How long each output is, and each text its judges read, in characters. */
	outputSize: number;
}

type Row = Record<string, string | number | null>;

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
	const long = (text: string) => text.padEnd(outputSize, ` ${text}`);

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
			insertInto(database, "comparisons", [
				{ ...numbered(row), n: newest, experiment: of },
			]);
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
	})();
	database.close();
	return shop;
}
