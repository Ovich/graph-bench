// The stand-in's "[vary]" (T136d) and the experiment feed's outcomes on it: an answer that follows the prompt, a quality
// stable per prompt and jittered a little per send; then the feed's own prompts, judged by the scripted judge in both
// orders as the bench hands pairs out, come to a better version, a can't-tell one, and pairs split by order. The
// stand-in runs as its own process (AGENTS.md rule 3: the workspace never imports it).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { winRateOf } from "../../apps/gbench/src/compare/reading/intervals";
import { pairwiseFileOf } from "../../apps/gbench/src/compare/judge-files";
import { freeLoopbackPort } from "../../apps/gbench/src/lib/free-port";
import { VARIED_PROMPTS } from "./js-feeds";
import { scriptedAnswers } from "./scripted-judge";

const STAND_IN = resolve(
	import.meta.dir,
	"../../examples/anthropic-stub/anthropic-stub.mjs",
);
const READY_LIMIT_MS = 10_000;
/** The stand-in's default: STUB_VARY_JITTER. */
const JITTER = 0.03;
const QUALITY = /quality (\d\.\d\d)\./;
const DEFAULT_ANSWER = "The stand-in answers in six tokens.";
/** The cases the feed's experiment holds at least, and the replays a case asks of each version (experiment/replays.ts). */
const NOTES = [
	"Drove forklifts on night shifts",
	"Led a team of four pickers",
	"Cut picking errors by a third",
	"Trained new hires on the scanner",
	"Kept the cold room stocked",
	"Ran the weekly stock count",
];
const REPLAYS = 3;

let standIn: ReturnType<typeof Bun.spawn>;
let base = "";
const folder = mkdtempSync(join(tmpdir(), "gb-vary-"));

beforeAll(async () => {
	const port = freeLoopbackPort();
	standIn = Bun.spawn([process.execPath, STAND_IN, String(port)], {
		env: { ...process.env, STUB_FIRST_MS: "0", STUB_TOKEN_MS: "0" },
		stdout: "pipe",
		stderr: "inherit",
		windowsHide: true,
	});
	base = `http://127.0.0.1:${port}`;
	const until = Date.now() + READY_LIMIT_MS;
	while (Date.now() < until) {
		if (
			await fetch(base).then(
				() => true,
				() => false,
			)
		)
			return;
		await Bun.sleep(100);
	}
	throw new Error("the stand-in did not answer");
});

afterAll(() => {
	standIn.kill();
	rmSync(folder, { recursive: true, force: true });
});

/** The stand-in's text answer to one user text, unstreamed. */
async function answerTo(userText: string): Promise<string> {
	const response = await fetch(`${base}/v1/messages`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			model: "claude-haiku-5-5",
			max_tokens: 64,
			messages: [{ role: "user", content: userText }],
		}),
	});
	const message = (await response.json()) as { content: { text: string }[] };
	return message.content[0]?.text ?? "";
}

const qualityOf = (text: string) => Number(QUALITY.exec(text)?.[1]);
const tagOf = (text: string) => text.split(" ")[2];

test("[vary]: the same prompt answers the same tag and quality whatever the case; another prompt answers otherwise", async () => {
	const [one, other] = await Promise.all([
		answerTo(`${VARIED_PROMPTS.original}: Drove forklifts`),
		answerTo(`${VARIED_PROMPTS.original}: Led a team`),
	]);
	expect(one).toMatch(/^The stand-in's \w{6} answer, quality \d\.\d\d\.$/);
	expect(tagOf(one)).toBe(tagOf(other));
	expect(Math.abs(qualityOf(one) - qualityOf(other))).toBeLessThanOrEqual(
		2 * JITTER + 0.01,
	);
	const changed = await answerTo(`${VARIED_PROMPTS.better}: Drove forklifts`);
	expect(tagOf(changed)).not.toBe(tagOf(one));
});

test("[vary]: replays of one body differ a little, within the jitter", async () => {
	const body = `${VARIED_PROMPTS.cantTell}: Kept the cold room stocked`;
	const replays = await Promise.all(
		Array.from({ length: 12 }, () => answerTo(body)),
	);
	const qualities = replays.map(qualityOf);
	expect(new Set(replays).size).toBeGreaterThan(1);
	expect(Math.max(...qualities) - Math.min(...qualities)).toBeLessThanOrEqual(
		2 * JITTER + 0.01,
	);
});

test("without [vary] the stand-in answers as ever", async () => {
	expect(await answerTo("Say what this person did: Drove forklifts")).toBe(
		DEFAULT_ANSWER,
	);
});

/** The version's share of one judge file's picks, by pair: pick B is the version's when it is shown second. */
function sharesOf(
	cases: { a: string; b: string; id: string }[][],
	versionSecond: boolean,
	name: string,
): Map<string, number> {
	const file = join(folder, `${name}.txt`);
	const answers = join(folder, `${name}.jsonl`);
	const question = {
		name: "says what they did",
		asks: "Which profile says more plainly what the person did?",
	} as Parameters<typeof pairwiseFileOf>[0];
	const shown = cases.map((pairs, at) => ({
		name: `case ${at + 1}`,
		replies: pairs.map(({ a, b, id }) => ({
			id,
			lines: [
				["output A", versionSecond ? a : b],
				["output B", versionSecond ? b : a],
			] as [string, string][],
		})),
	}));
	writeFileSync(file, pairwiseFileOf(question, shown, answers));
	const { to, lines } = scriptedAnswers(file);
	expect(to).toBe(answers);
	const versionPick = versionSecond ? "B" : "A";
	return new Map(
		lines
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line) as { pair: string; pick: string })
			.map(({ pair, pick }) => [
				pair,
				pick === "tie" ? 0.5 : pick === versionPick ? 1 : 0,
			]),
	);
}

/** A version against the original over the cases, as the bench reads it: each pair in both orders, a case its pairs' mean. */
async function outcomeOf(version: string, name: string) {
	const samplesOf = (prompt: string) =>
		Promise.all(
			NOTES.map((note) =>
				Promise.all(
					Array.from({ length: REPLAYS }, () => answerTo(`${prompt}: ${note}`)),
				),
			),
		);
	const [original, tried] = await Promise.all([
		samplesOf(VARIED_PROMPTS.original),
		samplesOf(version),
	]);
	const cases = original.map((samples, at) =>
		samples.map((a, sample) => ({
			a,
			b: tried[at]?.[sample] ?? "",
			id: `p-${at + 1}-${sample + 1}`,
		})),
	);
	const second = sharesOf(cases, true, `${name}-1`);
	const first = sharesOf(cases, false, `${name}-2`);
	const shareOf = (id: string) =>
		((second.get(id) ?? 0) + (first.get(id) ?? 0)) / 2;
	const deltas = cases.map(
		(held) =>
			(2 * held.reduce((sum, { id }) => sum + shareOf(id), 0)) / held.length -
			1,
	);
	return {
		winRate: winRateOf(deltas),
		splits: cases.flat().filter(({ id }) => second.get(id) !== first.get(id))
			.length,
	};
}

test("the feed's better version wins every pair: its win rate's interval lies above even", async () => {
	const { winRate, splits } = await outcomeOf(VARIED_PROMPTS.better, "better");
	expect(winRate.low).toBeGreaterThan(0.5);
	expect(splits).toBe(0);
});

test("the feed's can't-tell version: every pair split by order, its interval holding even", async () => {
	const { winRate, splits } = await outcomeOf(
		VARIED_PROMPTS.cantTell,
		"cant-tell",
	);
	expect(winRate.low).toBeLessThan(0.5);
	expect(winRate.high).toBeGreaterThan(0.5);
	expect(splits).toBe(NOTES.length * REPLAYS);
});

test("the scripted judge picks the first choice where an output carries no quality", () => {
	const file = join(folder, "plain.txt");
	writeFileSync(
		file,
		pairwiseFileOf(
			{ name: "plain", asks: "Which?" } as Parameters<typeof pairwiseFileOf>[0],
			[
				{
					name: "case 1",
					replies: [
						{
							id: "p-1",
							lines: [
								["output A", DEFAULT_ANSWER],
								["output B", DEFAULT_ANSWER],
							],
						},
					],
				},
			],
			join(folder, "plain.jsonl"),
		),
	);
	const [answer] = scriptedAnswers(file).lines.trim().split("\n");
	expect(JSON.parse(answer ?? "{}")).toMatchObject({
		pair: "p-1",
		pick: "A",
		read: "whole",
	});
	expect(readFileSync(file, "utf8")).toContain("p-1");
});
