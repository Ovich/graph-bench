// The experiments of the generated records (dev tooling, never shipped), in a process of its own, for it runs the code of
// the build it is given: `bun fill-experiments.ts <build root>`. The made-up shop of the experiment's own tests, its
// experiments opened, tried, judged and ended by their verbs, no server and no model; prints where it left them.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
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
/** Runs of another graph: what a page's lists and its spend are read over. */
const OTHER_RUNS = 300;
const ACTIVITY_ROWS = 4_000;
/** An output of one line: a judge file breaks one longer than 1,500 characters, and the stand-in judge reads lines. */
const OUTPUT_WORDS = "and here is all that was said of it ".repeat(36);

const shop = shopWith({
	conversations: CONVERSATIONS,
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

/** One experiment, its two versions tried on most conversations and judged; `ended`: one checked on the rest, then over. */
async function experimentMade(n: number, isEnded: boolean) {
	// its own words in every commit: a replay is taken again for the same code
	shop.commit(folder, `thank you, order ${n} comes Monday`);
	const file = join(folder, `experiment-${n}.yaml`);
	writeFileSync(file, FILE_LISTED);
	await typed("start", file, isEnded ? {} : { beside: true });
	const exp = String(n);
	const cases = String(CONVERSATIONS - CONFIRMED_ON);
	const replies = [
		`thank you, your order ${n} comes Monday ${OUTPUT_WORDS}`,
		`Monday it comes, warm thanks for order ${n} ${OUTPUT_WORDS}`,
	];
	for (const [at, reply] of replies.entries())
		await Promise.all([
			typed("try", shop.worktree(`work-${n}-${at}`, reply), {
				exp,
				cases,
				replays: "4",
			}),
			judging(exp),
		]);
	if (!isEnded) return;
	await Promise.all([
		typed("finish", "v2", { exp, confirm: true, cases: String(CONFIRMED_ON) }),
		judging(exp),
	]);
	await typed("finish", undefined, { exp });
}

for (let n = 1; n <= ENDED + NEVER_ENDED; n++) {
	const began = performance.now();
	await experimentMade(n, n <= ENDED);
	console.error(`exp:${n} ${Math.round(performance.now() - began)} ms`);
}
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
