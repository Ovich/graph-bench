// Judges for the tests of `compare`: they read their file as an agent would, its text alone, and write their picks where it
// says. What they find better is a rule on the two replies.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { VerbAnswer } from "@graph-bench/contracts";
import { labNames, type TagBench, tagBench } from "./tag-unit-bench";

export const RUBRIC = [
	{ name: "clear", asks: "Is it understood on one reading?" },
	{ name: "answers them", asks: "Does it meet what was asked?" },
];

export interface SeenPair {
	id: string;
	replies: [string, string];
	facts: string;
}

/** What a judge sees of its file. */
export function judgeFileRead(path: string): {
	told: string;
	picks: string;
	pairs: SeenPair[];
} {
	const text = readFileSync(path, "utf8");
	const picks = /and nothing else, to\n(.*)\n/.exec(text)?.[1] ?? "";
	const [told = "", ...cases] = text.split(/^## case \d+$/m);
	return {
		told,
		picks,
		pairs: cases.map((each) => {
			const [, facts = "", id = "", one = "", two = ""] =
				/^([\s\S]*?)^(p-\w+)\n {2}reply A:\n([\s\S]*?)\n {2}reply B:\n([\s\S]*)$/m.exec(
					each,
				) ?? [];
			const plain = (reply: string) => reply.replace(/^ {4}/gm, "").trim();
			return { id, facts, replies: [plain(one), plain(two)] };
		}),
	};
}

export type Rule = (one: string, two: string) => "1" | "2" | "tie";
/** A judge's line, per criterion (criterion-verdicts#D2): the rule's pick on every criterion, reason first. */
export const lineOf = (pair: SeenPair, rule: Rule, names = RUBRIC) => {
	const better = rule(...pair.replies);
	const pick = { 1: "A", 2: "B", tie: "tie" }[better];
	return JSON.stringify({
		pair: pair.id,
		criteria: Object.fromEntries(
			names.map(({ name }) => [name, { why: `by the rule: ${better}`, pick }]),
		),
	});
};

/** Each version compared targets every criterion of the rubric: what keeps and confirmations rest on (criterion-verdicts#D3). */
export async function targetedAll(
	bench: {
		experimentVerb: (
			flags: Record<string, string | boolean>,
		) => Promise<VerbAnswer>;
	},
	versions: readonly string[],
	names = RUBRIC,
): Promise<void> {
	for (const version of versions)
		if (version !== "original")
			await bench.experimentVerb({
				version,
				targets: names.map(({ name }) => name).join(","),
			});
}

export const filesOf = (answer: VerbAnswer): string[] =>
	answer.text
		.split("\n")
		.flatMap((line) => /Read (.*judge-\d+\.txt), whole/.exec(line)?.[1] ?? []);

/** Every judge of an answer does its work. */
export function judged(answer: VerbAnswer, rule: Rule): void {
	for (const path of filesOf(answer)) {
		const { picks, pairs } = judgeFileRead(path);
		if (!existsSync(picks))
			writeFileSync(picks, pairs.map((pair) => lineOf(pair, rule)).join("\n"));
	}
}

/** The reply that holds a word wins; both or neither, a tie. */
export const holds =
	(word: string): Rule =>
	(one, two) =>
		one.includes(word) === two.includes(word)
			? "tie"
			: one.includes(word)
				? "1"
				: "2";

/** A bench with an original and one version on each case, both answered; replies say which request they answer. */
export async function comparedBench(
	count: number,
	options: {
		n?: string;
		good?: unknown;
		more?: Record<string, unknown>;
		budget?: number;
		/** Labs of the test set, tagged `h`: the versions are sent on the tuning set alone. */
		test?: string[];
	} = {},
): Promise<{
	bench: TagBench;
	cases: string[];
	send: (words: string, n?: string) => Promise<void>;
}> {
	const bench = tagBench();
	const cases = labNames(count);
	let turn = 0;
	bench.reply(
		(_lab, _nth, words = "original") =>
			new Response(
				[
					{ type: "message_start", message: { usage: { input_tokens: 10 } } },
					{
						type: "content_block_start",
						index: 0,
						content_block: { type: "text", text: "" },
					},
					{
						type: "content_block_delta",
						index: 0,
						delta: { type: "text_delta", text: `${words} answer ${turn++}` },
					},
					{ type: "message_delta", delta: {}, usage: { output_tokens: 5 } },
					{ type: "message_stop" },
				]
					.map((event) => `data: ${JSON.stringify(event)}\n\n`)
					.join(""),
			),
	);
	const n = options.n ?? "3";
	for (const name of cases) await bench.lab(name, "t", "what is asked");
	for (const name of options.test ?? [])
		await bench.lab(name, "h", "what is asked");
	await bench.experiment(
		options.budget ?? 50,
		"at-end",
		options.good ?? RUBRIC,
		options.more,
	);
	await bench.resend({ tag: "t", n });
	const send = async (said: string, tries = n) => {
		for (const name of cases) await bench.lab(name, "t", "what is asked", said);
		await bench.resend({ tag: "t", n: tries, why: said });
	};
	return { bench, cases, send };
}
