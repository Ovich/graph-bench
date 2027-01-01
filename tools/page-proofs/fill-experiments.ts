// The experiments of the generated records (dev tooling, never shipped), in a process of its own, for it runs the code of
// the build it is given: `bun fill-experiments.ts <build root> [<how many past ones are long>]`. The made-up shop of the experiment's own tests, its
// experiments opened, tried, judged and ended by their verbs, no server and no model; prints where it left them.
import { Database } from "bun:sqlite";
import { writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { VerbHandler } from "../../apps/gbench/src/lib/verb-handler";
import type { Records } from "../../apps/gbench/src/records";
import type { VerbRequest } from "../../packages/contracts";

const source = join(process.argv[2] as string, "apps", "gbench", "src");
const from = <Module>(path: string) =>
	import(join(source, path)) as Promise<Module>;
const { answerJudgeFile, FILE, listOf, recordConversations, shopWith } =
	await from<typeof import("../../apps/gbench/src/experiment/shop.fixture")>(
		"experiment/shop.fixture.ts",
	);
const { finishVerbOf } = await from<
	typeof import("../../apps/gbench/src/experiment/finish-verb")
>("experiment/finish-verb.ts");
const { judgeVerbOf } = await from<
	typeof import("../../apps/gbench/src/experiment/judge-verb")
>("experiment/judge-verb.ts");
const { startVerb } = await from<
	typeof import("../../apps/gbench/src/experiment/start-verb")
>("experiment/start-verb.ts");
const { tryVerbOf } = await from<
	typeof import("../../apps/gbench/src/experiment/try-verb")
>("experiment/try-verb.ts");
const { inOwnNumbers } = await from<
	typeof import("../../apps/gbench/src/experiment/version-numbers")
>("experiment/version-numbers.ts");
const { inItsExperiment } = await from<
	typeof import("../../apps/gbench/src/experiment/which-experiment")
>("experiment/which-experiment.ts");

/** With the one the stand-in's graph is replayed in, 20 experiments, 9 of them never ended. */
const ENDED = 11;
const NEVER_ENDED = 8;
const CONVERSATIONS = 24;
const CONFIRMED_ON = 4;
/** What an experiment was worked on: a comparison a version and wave, each read again to say where it stands. */
const SHORT = { versions: 2, waves: 1, replays: 4 };
const LONG = { versions: 12, waves: 10, replays: 6 };
/** Those worked on for days as a field project's are, one ended and one never: 0.5 s and more to read one on 0.4.24. */
const LONG_ONES = [5, 15].slice(0, Number(process.argv[3] ?? 0));
/** An open one whose original alone is replayed, once a case: no comparison is drawn of it. */
const UNCOMPARED = 16;
/** How long the list of the judge files handed out is after months of work, in characters; and how one stands that no judge ever answered. */
const HANDED_OUT_SIZE = 875_000;
const GIVEN_UP = { at: 1, times: 3 };
/** Runs of another graph: what a page's lists and its spend are read over. */
const OTHER_RUNS = 300;
const ACTIVITY_ROWS = 4_000;
/** An output of one line: a judge file breaks one longer than 1,500 characters, and the stand-in judge reads lines. */
const OUTPUT_WORDS = "and here is all that was said of it ".repeat(36);

const shop = shopWith({
	conversations: CONVERSATIONS,
	dollars: 500,
	clockFrom: Date.now() - 3 * 24 * 60 * 60_000,
});
const { context, folder } = shop;
shop.ways.requestOf = (version) => ({
	model: "claude-haiku-5-5",
	messages: [{ role: "user", content: `${version}: ${OUTPUT_WORDS}` }],
});
shop.ways.sendOf = (reply) => ({ output: `${reply}, the shop`, isUsing: true });

const verbs: Record<string, VerbHandler<Records>> = {
	start: startVerb,
	try: tryVerbOf(shop.ways),
	finish: finishVerbOf(shop.ways),
	judge: judgeVerbOf({ answerMs: 2_000, startMs: 150, pollMs: 5 }),
};
/** A command as the bench answers it, its experiment found first; refused, it stops the filling. */
async function typed(
	verb: "start" | "try" | "finish" | "judge",
	word?: string,
	flags: Record<string, string | boolean> = {},
) {
	const request: VerbRequest = {
		verb,
		args: word ? [word] : [],
		...(word ? { typed: word } : {}),
		flags,
		folder,
	};
	const answer = await inItsExperiment(
		context,
		request,
		["gbench", verb, word].join(" "),
		(its, asked) =>
			inOwnNumbers(verbs[verb] as VerbHandler<Records>)(its, asked),
	);
	if (answer.exit === 1 || answer.exit === 2)
		throw new Error(`gbench ${verb} ${word ?? ""}: ${answer.text}`);
	return answer;
}

async function judging(exp: string) {
	for (;;) {
		const { data, exit } = await typed("judge", undefined, { exp });
		const { files } = (data ?? {}) as { files?: string[] };
		for (const file of files ?? []) answerJudgeFile(file);
		if (!files && exit === 0) return;
	}
}

const FILE_LISTED = FILE.replace(
	"  cases: {}\n",
	listOf(Array.from({ length: CONVERSATIONS }, (_, at) => `r${at + 1}`)),
).replace("    length: { check: words 2-12 }\n", "");

/** One opened and its original replayed, nothing to compare yet. */
async function originalAloneMade(n: number) {
	const file = join(folder, `experiment-${n}.yaml`);
	writeFileSync(file, FILE_LISTED);
	await typed("start", file, { beside: true });
	await typed("try", "original", {
		exp: String(n),
		cases: String(CONVERSATIONS - CONFIRMED_ON),
		replays: "1",
	});
}

/** What months of judging leave behind: a judge file of each long experiment's comparisons given up, and the list of all those handed out. */
function judgingOfMonthsLeft() {
	const database = new Database(
		join(shop.records.project.recordsFolder, "records.sqlite"),
	);
	database.run("PRAGMA busy_timeout = 10000");
	const comparisons = database
		.query<{ n: number; setup: string }, []>(
			`SELECT n, setup FROM comparisons WHERE experiment IN (${LONG_ONES.join(", ")})`,
		)
		.all()
		.map(({ n, setup }) => ({
			n,
			files: JSON.parse(setup).files as { path: string; answers: string }[],
		}));
	const givenUp = comparisons.flatMap(({ n, files }) => {
		const last = files.at(-1);
		if (!last) return [];
		database.run(
			"DELETE FROM judgements WHERE comparison = ? AND from_file = ?",
			[n, basename(last.answers)],
		);
		return [last.path];
	});
	const folderOfJudges = dirname(dirname(givenUp[0] as string));
	const entry = JSON.stringify([givenUp[0], GIVEN_UP]);
	const before = Array.from(
		{ length: Math.ceil(HANDED_OUT_SIZE / entry.length) },
		(_, at) =>
			join(folderOfJudges, `compare-${10_000 + at}`, "pairwise-thanks-1-1.txt"),
	);
	// a list for each place an experiment was opened in
	const lists = database
		.query<{ key: string; value: string }, []>(
			"SELECT key, value FROM meta WHERE key LIKE 'judge\\_files\\_handed\\_out%' ESCAPE '\\'",
		)
		.all();
	for (const { key, value } of lists)
		database.run("UPDATE meta SET value = ? WHERE key = ?", [
			JSON.stringify([
				...new Map([
					...JSON.parse(value),
					...[...givenUp, ...before].map((path) => [path, GIVEN_UP] as const),
				]),
			]),
			key,
		]);
	database.close();
}

/** One experiment, its versions tried on most conversations and judged; `ended`: one checked on the rest, then over. */
async function experimentMade(
	n: number,
	isEnded: boolean,
	{ versions, waves, replays }: typeof SHORT,
) {
	// its own words in every commit: a replay is taken again for the same code
	shop.commit(folder, `thank you, order ${n} comes Monday`);
	const file = join(folder, `experiment-${n}.yaml`);
	writeFileSync(file, FILE_LISTED);
	await typed("start", file, isEnded ? {} : { beside: true });
	const exp = String(n);
	const casesAWave = (CONVERSATIONS - CONFIRMED_ON) / waves;
	const replies = [
		`thank you, your order ${n} comes Monday ${OUTPUT_WORDS}`,
		`Monday it comes, warm thanks for order ${n} ${OUTPUT_WORDS}`,
	];
	for (let at = 0; at < versions; at++) {
		const worktree = shop.worktree(
			`work-${n}-${at}`,
			`${replies[at % replies.length]}${at}`,
		);
		for (let wave = 1; wave <= waves; wave++)
			await Promise.all([
				typed("try", worktree, {
					exp,
					cases: String(casesAWave * wave),
					replays: String(replays),
				}),
				judging(exp),
			]);
	}
	if (!isEnded) return;
	await Promise.all([
		typed("finish", "v2", { exp, confirm: true, cases: String(CONFIRMED_ON) }),
		judging(exp),
	]);
	await typed("finish", undefined, { exp });
}

for (let n = 1; n <= ENDED + NEVER_ENDED; n++) {
	const began = performance.now();
	if (n === UNCOMPARED) await originalAloneMade(n);
	else
		await experimentMade(n, n <= ENDED, LONG_ONES.includes(n) ? LONG : SHORT);
	console.error(`exp:${n} ${Math.round(performance.now() - began)} ms`);
}
if (LONG_ONES.length) judgingOfMonthsLeft();
recordConversations(shop.records, OTHER_RUNS, { graph: "desk_help" });
for (let row = 0; row < ACTIVITY_ROWS; row++)
	shop.records.activity.add({
		kind: row % 10 ? "event" : "verb",
		act: row % 10 === 0,
		graphId: "shop",
		text: `replayed r${row % CONVERSATIONS}: ${"x".repeat(160)}`,
	});
shop.records.close();
console.log(JSON.stringify({ root: dirname(folder), folder }));
process.exit(0);
