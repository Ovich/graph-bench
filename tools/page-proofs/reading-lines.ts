// Every command line that only reads, for the records there are (dev tooling, never shipped): `show` in all its forms, the
// brief, `find`, `budget`, `projects`, `doctor`, each typed on what the records name.
import type { Database, SQLQueryBindings } from "bun:sqlite";

export interface ReadingLine {
	/** The form it is of: `show <version> --diff`. */
	form: string;
	args: string[];
}

/** How many of each kind are read, the newest and the oldest in turn: a form is the same code for each. */
const OF_EACH = 3;

/** The newest and the oldest, then those between: both ends of what a form meets. */
function bothEnds<Row>(rows: readonly Row[], most = OF_EACH): Row[] {
	const newest = rows.slice(0, Math.ceil(most / 2));
	const rest = rows.slice(newest.length);
	const oldest = most > newest.length ? rest.slice(newest.length - most) : [];
	return [...newest, ...oldest];
}

/** `show` of one address in each of these ways; a way's own words after `--`. */
const shownIn = (
	form: string,
	address: string,
	ways: readonly string[][],
): ReadingLine[] =>
	ways.map((way) => ({
		form: ["show", form, ...way.filter((word) => word.startsWith("--"))].join(
			" ",
		),
		args: ["show", address, ...way],
	}));

const WHOLE: string[] = [];
const IN_JSON = ["--json"];

const OF_VERSION = [
	WHOLE,
	IN_JSON,
	["--diff"],
	["--sent"],
	["--lost"],
	["--no"],
	["--judging"],
	["--against", "original"],
	["--against", "v1"],
];
const OF_REPLAYED_CASE = [
	WHOLE,
	IN_JSON,
	["--diff"],
	["--sent"],
	["--calls"],
	["--calls", "all"],
	["--no"],
	["--store"],
	["--against", "v1"],
];
const OF_RUN = [
	WHOLE,
	IN_JSON,
	["--checkpoints"],
	["--state"],
	["--state", "--all", "--steps"],
	["--cost"],
	["--cache"],
	["--store"],
	["--client"],
	["--check"],
	["--find", "a"],
];
const OF_CALL = [WHOLE, IN_JSON, ["--context-diff"], ["--full"]];
const OF_TIME = [
	WHOLE,
	IN_JSON,
	["--cost"],
	["--cache"],
	["--state"],
	["--client"],
	["--store"],
];
const OF_GRAPH = [WHOLE, IN_JSON, ["--input-example"], ["--state-schema"]];
const OF_LAB = [WHOLE, IN_JSON, ["--diff"]];

const PLAIN: readonly string[][] = [
	[],
	["--json"],
	["show"],
	["show", "--json"],
	["show", "@interrupted"],
	["budget"],
	["budget", "--json"],
	["projects"],
	["doctor"],
	["find", "a"],
	["find", "no such words"],
	// what is named nowhere is refused in the same words
	["show", "v99"],
	["show", "exp:999"],
	["show", "compare:999"],
	["show", "nowhere/r1"],
];

export function readingLines(records: Database): ReadingLine[] {
	const rows = <Row>(sql: string, ...bound: SQLQueryBindings[]) =>
		records.query<Row, SQLQueryBindings[]>(sql).all(...bound);
	const experiments = bothEnds(
		rows<{ n: number; versions: string }>(
			"SELECT n, json_extract(setup, '$.versions') AS versions FROM experiments ORDER BY n DESC",
		),
	);
	const ofExperiments = experiments.flatMap(({ n, versions }) => {
		const count = (JSON.parse(versions) as string[]).length;
		const named = ["original", ...(count > 1 ? ["v1", `v${count - 1}`] : [])];
		const replayed = rows<{ name: string; k: number }>(
			`SELECT case_name AS name, COUNT(*) AS k FROM samples WHERE id IN
			(SELECT sample_id FROM experiment_samples WHERE experiment = ?) GROUP BY case_name ORDER BY case_name`,
			n,
		);
		return [
			...shownIn("exp:<n>", `exp:${n}`, [WHOLE, IN_JSON, ["--diff"]]),
			...[...new Set(named)].flatMap((version) => [
				...shownIn("<version>", `exp:${n}/${version}`, OF_VERSION),
				...bothEnds(replayed, 2).flatMap(({ name }) => [
					...shownIn(
						"<version>/<case>",
						`exp:${n}/${version}/${name}`,
						OF_REPLAYED_CASE,
					),
					...shownIn(
						"<version>/<case>/<replay>",
						`exp:${n}/${version}/${name}/1`,
						[WHOLE],
					),
					...shownIn(
						"<version>/<case>/<replay>/<call>",
						`exp:${n}/${version}/${name}/1/1`,
						[WHOLE],
					),
				]),
			]),
		];
	});
	const comparisons = bothEnds(
		rows<{ n: number }>("SELECT n FROM comparisons ORDER BY n DESC"),
		6,
	).flatMap(({ n }) => [
		...shownIn("compare:<n>", `compare:${n}`, [WHOLE, IN_JSON]),
		...shownIn("compare:<n>/p<k>", `compare:${n}/p1`, [WHOLE]),
	]);
	const graphs = rows<{ graph: string }>(
		"SELECT DISTINCT graph_id AS graph FROM runs ORDER BY graph_id",
	).flatMap(({ graph }) => {
		const runs = bothEnds(
			rows<{ run: string; thread: string }>(
				"SELECT name AS run, thread_id AS thread FROM runs WHERE graph_id = ? ORDER BY started_at DESC, name",
				graph,
			),
			2,
		);
		return [
			...shownIn("<graph>", graph, OF_GRAPH),
			...runs.flatMap(({ run, thread }) => [
				...shownIn("<graph>/<run>", `${graph}/${run}`, OF_RUN),
				...shownIn("<graph>/<run>/<call>", `${graph}/${run}/0001`, OF_CALL),
				...shownIn("<graph>/thread:<id>", `${graph}/thread:${thread}`, [WHOLE]),
				{
					form: "find --in <graph>/<run>",
					args: ["find", "a", "--in", `${graph}/${run}`],
				},
			]),
		];
	});
	const days = bothEnds(
		rows<{ day: string }>(
			"SELECT DISTINCT date(started_at, 'localtime') AS day FROM runs ORDER BY day DESC",
		),
		2,
	).flatMap(({ day }) => shownIn("@<day>", `@${day}`, OF_TIME));
	const labs = bothEnds(
		rows<{ name: string }>("SELECT name FROM labs ORDER BY created DESC"),
	).flatMap(({ name }) => shownIn("lab:<name>", `lab:${name}`, OF_LAB));
	return [
		...PLAIN.map((args) => ({ form: args.join(" ") || "the brief", args })),
		...ofExperiments,
		...comparisons,
		...graphs,
		...days,
		...labs,
	];
}
