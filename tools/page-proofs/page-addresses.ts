// Every address of the page a set of records answers at (dev tooling, never shipped), route by route: found in the
// records, and, for what only an answer names (a run's calls, a comparison's pairs), in the answers of the first build
// asked. A route of the server that is not here fails the proof: none goes unasked without a word.
import type { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { RANGE_VIEWS, replayNameOf } from "../../packages/contracts";

export interface FoundIn {
	records: Database;
	/** What the first build answers at an address. */
	read: (address: string) => Promise<unknown>;
	/** When it was started (ISO): what the records hold since is its own. */
	since: string;
	/** The most of a kind asked, the newest first. */
	most: number;
}

type Addresses = (found: FoundIn) => string[] | Promise<string[]>;

const inPath = encodeURIComponent;
const rowsOf = <Row>({ records, most }: FoundIn, sql: string): Row[] =>
	records.query<Row, [number]>(`${sql} LIMIT ?`).all(most);

interface RunFound {
	graph: string;
	run: string;
	thread: string;
	at: string;
}
const runsOf = (found: FoundIn) =>
	rowsOf<RunFound>(
		found,
		"SELECT graph_id AS graph, name AS run, thread_id AS thread, started_at AS at FROM runs ORDER BY started_at DESC, name",
	);
/** One replay of each version of each experiment, read as a run is; the others differ by their words alone. */
const replaysOf = (found: FoundIn) =>
	rowsOf<{ id: string; graph: string }>(
		found,
		`SELECT MIN(held.sample_id) AS id, json_extract(experiments.setup, '$.file.read.workOn.graph') AS graph
		FROM experiment_samples AS held JOIN experiments ON experiments.n = held.experiment
		GROUP BY held.experiment, held.version ORDER BY held.experiment DESC, held.version`,
	).map(({ id, graph }) => ({ graph, run: replayNameOf(id) }));

const ofEachRun =
	(under: "runs" | "state", rest = ""): Addresses =>
	(found) =>
		[...runsOf(found), ...replaysOf(found)].map(
			({ graph, run }) =>
				`/api/${under}/${inPath(graph)}/${inPath(run)}${rest}`,
		);

/** What `named` finds in each answer at these addresses, each address followed by it. */
const inAnswersOf =
	(at: Addresses, named: (answer: never) => string[]): Addresses =>
	async (found) => {
		const addresses: string[] = [];
		for (const address of await at(found)) {
			const answer = await found.read(address);
			if (answer)
				addresses.push(
					...named(answer as never).map((rest) => `${address}${rest}`),
				);
		}
		return addresses;
	};

const experimentsOf = (found: FoundIn) =>
	rowsOf<{ n: number; versions: number }>(
		found,
		"SELECT n, json_array_length(setup, '$.versions') AS versions FROM experiments ORDER BY n DESC",
	);
/** In the experiment's own numbering: the original, then v1, v2… */
const ofEachVersion =
	(rest = ""): Addresses =>
	(found) =>
		experimentsOf(found).flatMap(({ n, versions }) =>
			[
				"original",
				...Array.from({ length: versions - 1 }, (_, at) => `v${at + 1}`),
			].map((version) => `/api/experiments/${n}/versions/${version}${rest}`),
		);
const comparisons: Addresses = (found) =>
	rowsOf<{ n: number }>(found, "SELECT n FROM comparisons ORDER BY n DESC").map(
		({ n }) => `/api/comparisons/${n}`,
	);
const itsPairs = ({ pairs = [] }: { pairs?: { id: string }[] }) =>
	pairs.map(({ id }) => `/pairs/${inPath(id)}`);

const calls = inAnswersOf(
	(found) => ofEachRun("runs", "/calls")(found),
	(rows: { number?: string }[]) =>
		rows.flatMap(({ number }) => (number ? [`/${number}`] : [])),
);
const labs: Addresses = (found) =>
	rowsOf<{ name: string }>(
		found,
		"SELECT name FROM labs ORDER BY created DESC",
	).map(({ name }) => `/api/labs/${inPath(name)}`);

/** The ranges a page asks: all there is, each graph's, a part of the time, one thread, one replay. */
const ranges: Addresses = (found) => {
	const runs = runsOf(found);
	const all = new URLSearchParams({ from: new Date(0).toISOString() });
	const graphs = [...new Set(runs.map(({ graph }) => graph))];
	const middle = runs.at(Math.floor(runs.length / 2));
	const queries = [
		`${all}`,
		...graphs.map((graph) => `${all}&graph=${inPath(graph)}`),
		...(middle && runs[0]
			? [
					`from=${inPath(middle.at)}&to=${inPath(runs[0].at)}&underWay`,
					`to=${inPath(middle.at)}`,
					`${all}&thread=${inPath(middle.thread)}`,
				]
			: []),
		...replaysOf(found)
			.slice(0, 1)
			.map(({ run }) => `replay=${inPath(run)}`),
	];
	return RANGE_VIEWS.flatMap((view) =>
		queries.map((query) => `/api/range/${view}?${query}`),
	);
};

/** The experiments, each as its list draws it, and where a build up to 0.4.24 gives them, each whole (page-apart#D5). */
export const EXPERIMENTS_LISTED = "/api/experiments-listed";
export const EXPERIMENTS_LISTED_BEFORE = "/api/experiments";
/** One whole; before it had an address of its own, that list gave each so. */
export const ONE_EXPERIMENT = "/api/experiments/:n";

const ROUTES: Record<string, Addresses | { notAsked: string }> = {
	"/": () => ["/"],
	"/api/*": () => ["/api/no-such-address"],
	"/api/state": () => ["/api/state"],
	"/api/live": () => ["/api/live"],
	"/api/activity": () => ["/api/activity", "/api/activity?since=0"],
	"/api/commands": () => ["/api/commands"],
	"/api/commands/:id": async (found) => {
		const kept = (await found.read("/api/commands")) as {
			id: string;
			at: string;
		}[];
		return kept
			.filter(({ at }) => at < found.since)
			.toReversed()
			.slice(0, found.most)
			.map(({ id }) => `/api/commands/${id}`);
	},
	"/api/feedback": {
		notAsked: "the machine's own log, in no project's records",
	},
	"/api/spending": () => ["/api/spending"],
	"/api/spending/:month": async (found) =>
		((await found.read("/api/spending")) as { months: string[] }).months.map(
			(month) => `/api/spending/${month}`,
		),
	"/api/runs": (found) => [
		"/api/runs",
		...new Set(
			runsOf(found).map(({ graph }) => `/api/runs?graph=${inPath(graph)}`),
		),
	],
	"/api/range/:view": ranges,
	"/api/runs/:graphId/:run": ofEachRun("runs"),
	"/api/runs/:graphId/:run/calls": ofEachRun("runs", "/calls"),
	"/api/runs/:graphId/:run/client": ofEachRun("runs", "/client"),
	"/api/runs/:graphId/:run/cost": ofEachRun("runs", "/cost"),
	"/api/runs/:graphId/:run/store": ofEachRun("runs", "/store"),
	"/api/runs/:graphId/:run/cache": ofEachRun("runs", "/cache"),
	"/api/runs/:graphId/:run/calls/:call": calls,
	"/api/runs/:graphId/:run/calls/:call/copy": async (found) =>
		(await calls(found)).map((address) => `${address}/copy`),
	"/api/state/:graphId/:run": ofEachRun("state"),
	"/api/state/:graphId/:run/head": ofEachRun("state", "/head"),
	"/api/state/:graphId/:run/snapshot": async (found) => [
		...(await ofEachRun("state", "/snapshot")(found)),
		...rowsOf<{ graph: string; run: string; checkpoint: string }>(
			found,
			`SELECT graph_id AS graph, run_name AS run, MIN(checkpoint_id) AS checkpoint FROM checkpoint_states
			WHERE namespace = '' GROUP BY graph_id, run_name ORDER BY MIN(created_at) DESC`,
		).map(
			({ graph, run, checkpoint }) =>
				`/api/state/${inPath(graph)}/${inPath(run)}/snapshot?checkpoint=${inPath(checkpoint)}`,
		),
	],
	"/api/state/:graphId/:run/channel/:channel": (found) =>
		rowsOf<{ graph: string; run: string; channel: string }>(
			found,
			`SELECT DISTINCT graph_id AS graph, run_name AS run, each.key AS channel
			FROM checkpoint_states, json_each(checkpoint_states.channels) AS each
			ORDER BY checkpoint_states.created_at DESC, run, channel`,
		).map(
			({ graph, run, channel }) =>
				`/api/state/${inPath(graph)}/${inPath(run)}/channel/${inPath(channel)}`,
		),
	"/api/labs": () => ["/api/labs"],
	"/api/labs/:name": labs,
	"/api/labs/:name/copy": async (found) =>
		(await labs(found)).flatMap((address) =>
			["recorded", "files"].map((of) => `${address}/copy?of=${of}`),
		),
	"/api/labs/:name/run": { notAsked: "it sends to a model" },
	"/api/graphs/:graphId/structure": (found) =>
		[...new Set(runsOf(found).map(({ graph }) => graph))].flatMap((graph) =>
			["", "?xray=0"].map(
				(query) => `/api/graphs/${inPath(graph)}/structure${query}`,
			),
		),
	[EXPERIMENTS_LISTED]: () => [EXPERIMENTS_LISTED],
	[EXPERIMENTS_LISTED_BEFORE]: {
		notAsked: `a build up to 0.4.24 gives there what is compared at ${EXPERIMENTS_LISTED}; 404 since`,
	},
	[ONE_EXPERIMENT]: (found) =>
		experimentsOf(found).map(({ n }) => `/api/experiments/${n}`),
	"/api/experiments/:n/versions/:version": ofEachVersion(),
	"/api/experiments/:n/versions/:version/pairs/:pair": inAnswersOf(
		ofEachVersion(),
		itsPairs,
	),
	"/api/experiments/:n/versions/:version/confirmation":
		ofEachVersion("/confirmation"),
	"/api/experiments/:n/versions/:version/confirmation/pairs/:pair": inAnswersOf(
		ofEachVersion("/confirmation"),
		itsPairs,
	),
	"/api/experiments/:n/versions/:version/diff": ofEachVersion("/diff"),
	"/api/experiments/:n/calibration": (found) =>
		experimentsOf(found).map(({ n }) => `/api/experiments/${n}/calibration`),
	"/api/comparisons/:n": comparisons,
	"/api/comparisons/:n/pairs/:pair": inAnswersOf(comparisons, itsPairs),
};

/** The page's routes as a build's server names them. */
export function routesServed(buildRoot: string): string[] {
	const sources = join(buildRoot, "apps", "gbench", "src");
	const files = ["instance", "page"].flatMap((feature) => {
		try {
			return readdirSync(join(sources, feature), { recursive: true })
				.map((name) => join(sources, feature, String(name)))
				.filter(
					(path) => /\.ts$/.test(path) && !/\.(test|fixture|d)\.ts$/.test(path),
				);
		} catch {
			// a build from before `page/`
			return [];
		}
	});
	return [
		...new Set(
			files.flatMap((path) =>
				[...readFileSync(path, "utf8").matchAll(/"(\/api\/[^"\s]+)"/g)].map(
					([, route]) => route as string,
				),
			),
		),
	];
}

/** Every address of the page, as its route's pattern. */
export const PAGE_ROUTES: readonly string[] = Object.keys(ROUTES);

/** The routes a build serves that nothing here says how to ask. */
export const routesUnknown = (buildRoot: string): string[] =>
	routesServed(buildRoot).filter((route) => !(route in ROUTES));

export interface RouteAsked {
	route: string;
	addresses: string[];
	/** Why it is asked at none. */
	notAsked?: string;
}

/** Each route with its addresses, one after the other: a route's are found once those before it are answered. */
export async function* routesAsked(found: FoundIn): AsyncGenerator<RouteAsked> {
	for (const [route, its] of Object.entries(ROUTES)) {
		if (typeof its !== "function") {
			yield { route, addresses: [], notAsked: its.notAsked };
			continue;
		}
		const addresses = await its(found);
		yield addresses.length
			? { route, addresses }
			: { route, addresses, notAsked: "these records hold none" };
	}
}
