// `bun run page:answers [<records>] --against <ref>` (dev tooling, never shipped): whether this checkout's bench answers
// the page as another build does. Every page address the records name is asked of both, each on a copy of the same records
// at the same path, and compared answer by answer; exit 1 on a difference. With no records given it makes its own.
//   <records>            a records.sqlite, or the folder it is in; read, never written
//   --project <folder>   the repository those records are of: its versions' commits, for their changes; cloned
//   --most <n>           the newest n of each kind alone (runs, comparisons, …)
//   --show               the two values of each difference: they may be a person's data, so never by default
import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { type Difference, differencesOf } from "./answer-differences";
import {
	type Build,
	benchStarted,
	buildOf,
	type Place,
	recordsFolderOf,
	removeScratch,
	scratchFolder,
	snapshotOf,
	standInPortFree,
	standInServed,
} from "./bench";
import { GRAPH, generatedPlace } from "./generated-place";
import { givenPlace } from "./given-place";
import {
	EXPERIMENTS_LISTED,
	EXPERIMENTS_LISTED_BEFORE,
	ONE_EXPERIMENT,
	routesAsked,
	routesServed,
	routesUnknown,
} from "./page-addresses";

/** One heavy read of large records, at most. */
const ANSWER_LIMIT_MS = 5 * 60_000;
/** The bench's own start is over, its servers looked at, by then. */
const SETTLED_LIMIT_MS = 60_000;
const DIFFERENCES_PRINTED = 40;

interface Asked {
	route: string;
	address: string;
}

/** The page itself: its files' names change with its code, that each is served does not. */
async function pageServed(url: string): Promise<string> {
	const page = await fetch(`${url}/`);
	const html = await page.text();
	const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map(
		([, path]) => path as string,
	);
	const served = await Promise.all(
		files.map(async (path) => {
			const file = await fetch(`${url}${path}`);
			const size = (await file.arrayBuffer()).byteLength;
			return [file.status, file.headers.get("content-type"), size > 0];
		}),
	);
	const body = {
		// a checkout's line ends are its git's
		html: html.replace(/chunk-\w+/g, "chunk").replaceAll("\r\n", "\n"),
		files: served,
	};
	return `${page.status} ${page.headers.get("content-type")}\n${JSON.stringify(body)}`;
}

/** What an address answers, whole; of the live feed, its first message. */
async function answerAt(url: string, address: string): Promise<string> {
	if (address === "/") return pageServed(url);
	const response = await fetch(`${url}${address}`, {
		signal: AbortSignal.timeout(ANSWER_LIMIT_MS),
	});
	const type = response.headers.get("content-type");
	const head = `${response.status} ${type}\n`;
	if (!type?.startsWith("text/event-stream"))
		return head + (await response.text());
	const reader = response.body?.getReader();
	const { value } = (await reader?.read()) ?? {};
	await reader?.cancel();
	return head + new TextDecoder().decode(value).replace(/\d+/g, "<n>");
}

type AnswerAt = (asked: Asked) => Promise<string>;

/** What a build answers at each address; the list of experiments, asked of a build that has no such address, is what it
 * gives where it was, and one experiment the one of that list. */
function answersOf(build: Build, url: string): AnswerAt {
	const served = routesServed(build.root);
	const hasList = served.includes(EXPERIMENTS_LISTED);
	const hasOne = served.includes(ONE_EXPERIMENT);
	let list: Promise<string> | undefined;
	return async ({ route, address }) => {
		if (route === EXPERIMENTS_LISTED && !hasList)
			return answerAt(url, EXPERIMENTS_LISTED_BEFORE);
		if (route !== ONE_EXPERIMENT || hasOne) return answerAt(url, address);
		list ??= answerAt(url, EXPERIMENTS_LISTED_BEFORE);
		const answer = await list;
		const end = answer.indexOf("\n");
		const { experiments } = JSON.parse(answer.slice(end + 1)) as {
			experiments: { n: number }[];
		};
		const one = experiments.find(({ n }) => address.endsWith(`/${n}`));
		return `${answer.slice(0, end)}\n${JSON.stringify(one)}`;
	};
}

/** Until the page's state stands still: what a start does of its own is done. */
async function settled(url: string, since: string): Promise<void> {
	const deadline = performance.now() + SETTLED_LIMIT_MS;
	let last = "";
	while (performance.now() < deadline) {
		const now = await answerAt(url, "/api/state");
		if (last && !differencesOf("/api/state", last, now, since).length) return;
		last = now;
		await Bun.sleep(1_500);
	}
	throw new Error(`the bench's state still moves after ${SETTLED_LIMIT_MS} ms`);
}

/** Runs `ask` against the build's bench, up in the place as it was given. */
async function askedOf(
	build: Build,
	place: Place,
	restore: () => void,
	since: string,
	ask: (url: string, answerTo: AnswerAt) => Promise<void>,
): Promise<void> {
	restore();
	const began = performance.now();
	const bench = await benchStarted(build, place);
	try {
		await settled(bench.url, since);
		await ask(bench.url, answersOf(build, bench.url));
	} finally {
		await bench.stop();
	}
	console.log(
		`${build.name}: asked in ${Math.round((performance.now() - began) / 1000)} s`,
	);
}

/** Every address asked of the first build, its answers kept as files, in the order they were asked. */
async function answersKept(
	url: string,
	answerTo: AnswerAt,
	{
		recordsFile,
		since,
		most,
	}: { recordsFile: string; since: string; most: number },
	keep: (at: number, answer: string) => void,
): Promise<Asked[]> {
	const asked: Asked[] = [];
	const records = new Database(recordsFile, { readonly: true });
	const read = async (address: string) => {
		const answer = await answerAt(url, address);
		return answer.startsWith("200 ")
			? JSON.parse(answer.slice(answer.indexOf("\n") + 1))
			: undefined;
	};
	try {
		for await (const { route, addresses, notAsked } of routesAsked({
			records,
			read,
			since,
			most,
		})) {
			console.log(
				`  ${route}  ${notAsked ? `not asked: ${notAsked}` : addresses.length}`,
			);
			for (const address of addresses) {
				keep(asked.length, await answerTo({ route, address }));
				asked.push({ route, address });
			}
		}
	} finally {
		records.close();
	}
	return asked;
}

const wordsOf = ({ path, was, is }: Difference, isShown: boolean) =>
	isShown
		? `    ${path}: ${JSON.stringify(was)} -> ${JSON.stringify(is)}`
		: `    ${path}`;

async function main(): Promise<number> {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			against: { type: "string" },
			project: { type: "string" },
			most: { type: "string" },
			show: { type: "boolean", default: false },
		},
	});
	const { against, project, show } = values;
	if (!against) {
		console.error(
			"which build to compare with? bun run page:answers [<records>] --against <ref>",
		);
		return 2;
	}
	const [given] = positionals;
	const most = Number(values.most ?? Number.MAX_SAFE_INTEGER);
	standInPortFree();
	const scratch = scratchFolder();
	let standInStopped = () => {};
	try {
		const first = buildOf(against, scratch);
		const second = buildOf(undefined, scratch);
		const unknown = [first, second].flatMap(({ root }) => routesUnknown(root));
		if (unknown.length) {
			console.error(
				`routes this proof does not know how to ask: ${unknown.join(", ")}`,
			);
			return 2;
		}
		// made by the older build: its records are what the newer one opens on a person's machine
		const place = given
			? givenPlace(given, project, scratch)
			: await generatedPlace(first, scratch);
		if (!given) standInStopped = await standInServed(GRAPH);
		const restore = snapshotOf(place, scratch);
		const answers = join(scratch, "answers");
		mkdirSync(answers);
		const fileOf = (at: number) => join(answers, `${at}.txt`);
		const since = new Date().toISOString();
		let asked: Asked[] = [];
		await askedOf(first, place, restore, since, async (url, answerTo) => {
			asked = await answersKept(
				url,
				answerTo,
				{
					recordsFile: join(recordsFolderOf(place), "records.sqlite"),
					since,
					most,
				},
				(at, answer) => writeFileSync(fileOf(at), answer),
			);
		});
		const differing: { address: string; differences: Difference[] }[] = [];
		await askedOf(second, place, restore, since, async (_, answerTo) => {
			for (const [at, { route, address }] of asked.entries()) {
				const differences = differencesOf(
					route,
					readFileSync(fileOf(at), "utf8"),
					await answerTo({ route, address }),
					since,
				);
				if (differences.length) differing.push({ address, differences });
			}
		});
		for (const { address, differences } of differing.slice(
			0,
			DIFFERENCES_PRINTED,
		)) {
			console.log(`differs: ${address}`);
			for (const each of differences.slice(0, DIFFERENCES_PRINTED))
				console.log(wordsOf(each, show));
		}
		console.log(
			`${asked.length} addresses asked of ${first.name} and of ${second.name}: ${differing.length} differ`,
		);
		return differing.length ? 1 : 0;
	} finally {
		standInStopped();
		removeScratch(scratch);
	}
}

process.exit(await main());
