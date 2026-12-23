// sequential-testing §3.3–3.5, §3.7 (SQ5b): what `try` says of a round in waves, line by line and in its JSON, and the
// same answer from `show <version>` (parity P2 for a stop, P3 for a quick look).
import { expect, test } from "bun:test";
import type { VerbAnswer } from "@graph-bench/contracts";
import type { ExperimentRecord } from "../records";
import { type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

/** Never names the day first: it loses every pair on "says when", ties on kind. */
const WORSE = "thank you, it comes soon";
const BETTER = "Monday it comes, thank you";
/** Says when first, but thanks no one: better on says when, the guard kind breached. */
const COLDER = "Monday it comes";

const experimentOf = (shop: Shop) =>
	shop.records.experiments.get(1) as ExperimentRecord;

/** 12 conversations of 3 cases each: 6 worked on, in waves of 3 and 3; 6 held back. */
async function started(): Promise<Shop & { said: string[] }> {
	const shop = shopWith({
		conversations: 36,
		threadOf: (n) => `thread-${Math.ceil(n / 3)}`,
	});
	await shop.judged(shop.start());
	const said: string[] = [];
	shop.context.say = (line) => said.push(line);
	return Object.assign(shop, { said });
}

const show = (shop: Shop, version: string) =>
	showExperiment(shop.context, {
		verb: "show",
		args: [version],
		flags: {},
		folder: shop.folder,
	});

interface RoundData {
	outcome: { kind: string; word: string; final: boolean };
	waves: {
		wave: number;
		state: string;
		conversations: number;
		cases: { case: string; label?: string }[];
	}[];
	stopped: { afterWave: number; why: string } | null;
	next: { kind: string; line: string };
	round: { waves: unknown[] };
	heldBackRead: boolean;
}

const dataOf = (answer: VerbAnswer) => answer.data as RoundData;

test("SQ5b: try's first line is the plan; after each wave, its tally (§3.3, §3.4)", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", BETTER)));
	expect(shop.said).toContainEqual(
		expect.stringMatching(
			/^v1 · quick look, then 2 waves of 3 conversations · up to 54 replays \(~\$\d+\.\d+\) and 216 judgments · left \$\d+\.\d\d$/,
		),
	);
	expect(shop.said).toContain(
		"v1 · quick look · won 6 of 6 so far · not a verdict yet",
	);
	expect(shop.said).toContain(
		"v1 · wave 1 of 2 · won 3 of 3 so far · not a verdict yet",
	);
});

test("SQ5b: a futility stop: its line, the questions read so far, what was not sent, the cost; show says the same (P2)", async () => {
	const shop = await started();
	const answer = await shop.judged(shop.tryIt(shop.worktree("a", WORSE)));
	const lines = answer.text.split("\n");
	expect(lines[0]).toBe(`v1 · it says: ${WORSE}`);
	expect(lines[1]).toBe(
		"  better out of reach after wave 1 (3 of 6 conversations): stopped for futility · not won: 3 of 3 judged",
	);
	expect(lines).toContain("  says when: too few conversations · 3 of 6 judged");
	expect(lines).toContain(
		"  not replayed: wave 2 · 3 conversations · 24 replays and 96 judgments not sent · optional: gbench try v1 --full",
	);
	expect(lines.at(-1)).toMatch(/^ {2}cost \$\d+\.\d\d · left \$\d+\.\d\d$/);
	expect(answer.text).not.toMatch(/\b(better|worse) {2,}/);
	expect(answer.next).toEqual([
		"stopped: better out of reach · commit a new idea, then gbench try",
		"gbench show v1 --not-won",
	]);
	expect(dataOf(answer)).toMatchObject({
		outcome: { kind: "steer", word: "better out of reach", final: true },
		stopped: { afterWave: 1, why: "futility" },
		next: { kind: "show", line: "gbench show v1 --not-won" },
		heldBackRead: false,
	});
	expect(dataOf(answer).waves.map(({ wave, state }) => [wave, state])).toEqual([
		[0, "judged"],
		[1, "judged"],
		[2, "not replayed"],
	]);
	expect(dataOf(answer).round.waves).toHaveLength(3);
	// §3.7: every case of the round, each with its label (SQ7's, as show --not-won gives it)
	const cases = dataOf(answer).waves.flatMap((wave) => wave.cases);
	expect(cases).toHaveLength(6 + 18);
	for (const each of cases)
		expect(each).toEqual({
			case: expect.any(String),
			label: expect.any(String),
		});
	// the same line again, and show: the same answer, nothing sent
	const again = await shop.tryIt("v1");
	expect(again.text).toBe(answer.text);
	const shown = show(shop, "v1");
	expect(shown.text).toBe(answer.text);
	expect(shown.next).toEqual(answer.next);
});

test("SQ5b: a quick look: its tally, the questions not a verdict, what a later try continues; show and the Activity say it alike (P3)", async () => {
	const shop = await started();
	const answer = await shop.judged(
		shop.tryIt(shop.worktree("a", BETTER), { quick: true }),
	);
	const lines = answer.text.split("\n");
	expect(lines[0]).toBe(
		"v1 · quick look · 6 replays · 24 judgments · won 6 of 6 so far · not a verdict",
	);
	expect(lines).toContainEqual(
		expect.stringMatching(
			/^ {2}says when: \+100 \([−+]\d+ to \+100\) · not a verdict$/,
		),
	);
	expect(lines).toContain(
		"  not replayed: waves 1–2 · 48 replays · a later try continues from the quick look",
	);
	expect(answer.next).toEqual(["gbench try v1"]);
	expect(answer.said).toBe(
		"v1: quick look · 6 replays · won 6 of 6 so far · not a verdict",
	);
	expect(dataOf(answer)).toMatchObject({
		outcome: { kind: "steer", word: "quick look · not a verdict" },
		stopped: null,
		next: { kind: "try", line: "gbench try v1" },
	});
	const shown = show(shop, "v1");
	expect(shown.text).toBe(answer.text);
	expect(shown.next).toEqual(answer.next);
});

test("SQ5b: a complete round: today's verdict, its waves' line, kind verdict in the JSON", async () => {
	const shop = await started();
	const answer = await shop.judged(shop.tryIt(shop.worktree("a", BETTER)));
	expect(answer.text).toContain(
		"\n  waves: quick look, 1–2 judged · 54 replays · 216 judgments\n",
	);
	expect(dataOf(answer)).toMatchObject({
		outcome: { kind: "verdict", word: "better", final: true },
		stopped: null,
	});
	expect(dataOf(answer).next.kind).toMatch(/^(finish|show|try)$/);
	// show reads the same verdict and waves' line (the try's own how to go on aside)
	expect(show(shop, "v1").text).toContain(
		"\n  waves: quick look, 1–2 judged · 54 replays · 216 judgments\n",
	);
});

test("SQ5b: a guard breached on a complete round: the breach line, and next never finish", async () => {
	const shop = await started();
	const answer = await shop.judged(
		shop.tryIt(shop.worktree("a", COLDER), { full: true }),
	);
	expect(answer.text).toContain(
		"\n  kind breached: finish will refuse; commit a fix, then gbench try",
	);
	expect(answer.next.some((each) => each.startsWith("gbench finish"))).toBe(
		false,
	);
	expect(dataOf(answer).next.kind).not.toBe("finish");
	expect(experimentOf(shop).setup.rounds?.v1?.stopped).toBeUndefined();
});

test("SQ5b: a stopped version keeps its round at a re-ask: start judges what it holds as its wave, sends none of its replays, and the dry run counts none", async () => {
	const { mkdirSync, writeFileSync } = await import("node:fs");
	const { join } = await import("node:path");
	const { FILE } = await import("./shop.fixture");
	const shop = shopWith({
		conversations: 36,
		threadOf: (n) => `thread-${Math.ceil(n / 3)}`,
	});
	mkdirSync(join(shop.folder, "readers"), { recursive: true });
	const reader = (body: string) =>
		writeFileSync(
			join(shop.folder, "readers", "own.mjs"),
			`export default ({ nodes: [{ output }] }) => ${body};`,
		);
	reader("output.reply ?? output");
	shop.write(`${FILE}  read: ./readers/own.mjs\n`);
	await shop.judged(shop.start());
	const stopped = await shop.judged(shop.tryIt(shop.worktree("a", WORSE)));
	expect(experimentOf(shop).setup.rounds?.v1?.stopped).toMatchObject({
		afterWave: 1,
	});
	reader('"says: " + (output.reply ?? output)');
	const dry = (await shop.start({ "dry-run": true })).text;
	// train's words for a re-ask (V5-5): none of the stopped version's replays is asked for
	expect(dry).toMatch(
		/reader changed: \d+ of \d+ judgments asked again on the replays already kept; no new replays/,
	);
	const sent = shop.sent.length;
	const before = shop.records.comparisons.of(1).length;
	await shop.judged(shop.start());
	expect(shop.sent).toHaveLength(sent);
	const drawn = shop.records.comparisons
		.of(1)
		.slice(before)
		.filter(({ setup }) => setup.b === "v1");
	expect(drawn).toHaveLength(1);
	expect(drawn[0]?.setup.wave).toMatchObject({ k: 1, complete: false });
	const round = experimentOf(shop).setup.rounds?.v1;
	expect(round?.stopped).toMatchObject({ afterWave: 1 });
	expect(round?.done.find(({ wave }) => wave === 1)?.comparison).toBe(
		drawn[0]?.n,
	);
	// read as before: its stop, never a whole verdict on part of its replays
	const shown = show(shop, "v1");
	expect(shown.text.split("\n")[1]).toBe(stopped.text.split("\n")[1]);
	expect(shown.next).toEqual(stopped.next);
});

test("SQ5b: a complete round that can't tell says how many more conversations would settle it (its hint, §3.5)", async () => {
	const { readFileSync, writeFileSync } = await import("node:fs");
	const { judgeVerbOf } = await import("./judge-verb");
	const { answerJudgeFile } = await import("./shop.fixture");
	const { Compare } = await import("../compare");
	const shop = await started();
	/** Judges that prefer the version on half the worked conversations and see nothing between the two on the rest (3 up,
	 * 3 even: no clear difference, one more conversation or so would settle it); the shop's judges on the other questions. */
	const threads = [
		...new Set(
			shop.records.experiments.get(1)?.setup.waves?.conversations.flat() ?? [],
		),
	].sort();
	const losers = threads.slice(0, 3);
	const answerMixed = (path: string) => {
		const text = readFileSync(path, "utf8");
		if (!text.includes("criterion: says when:")) return answerJudgeFile(path);
		const drawn = shop.records.comparisons
			.of(1)
			.find(({ setup }) => setup.files.some((file) => file.path === path));
		const file = drawn?.setup.files.find((each) => each.path === path);
		const lines = [...text.matchAll(/^(p-[0-9a-f]{8})$/gm)].map(([, id]) => {
			const item = file?.items.find((each) => each.id === id);
			const pair = drawn?.setup.pairs.find(
				(each) =>
					"pair" in (item ?? {}) && each.id === (item as { pair: string }).pair,
			);
			const thread = pair ? (drawn?.setup.threads[pair.case] ?? pair.case) : "";
			const isWon = !losers.includes(thread);
			const versionFirst =
				(item as { first?: string } | undefined)?.first === "b";
			return JSON.stringify({
				pair: id,
				read: "whole",
				why: "by its conversation",
				pick: isWon ? (versionFirst ? "A" : "B") : "tie",
			});
		});
		writeFileSync(path.replace(/\.txt$/, ".jsonl"), lines.join("\n"));
	};
	const judging = async () => {
		const judge = judgeVerbOf({ answerMs: 2_000, startMs: 150, pollMs: 5 });
		for (;;) {
			const answer = await judge(shop.context);
			const { files } = (answer.data ?? {}) as { files?: string[] };
			for (const file of files ?? []) answerMixed(file);
			if (!files && answer.exit === 0) return;
		}
	};
	const [answer] = await Promise.all([
		shop.tryIt(shop.worktree("a", BETTER), { full: true }),
		judging(),
	]);
	const data = dataOf(answer);
	expect(data.outcome).toMatchObject({ kind: "verdict", word: "can't tell" });
	const comparison = shop.records.comparisons
		.of(1)
		.findLast(({ setup }) => setup.b === "v1" && setup.a === "original");
	const state = Compare.stateOf(shop.records, comparison?.n ?? 0);
	const main = state?.verdicts.find(({ guardrail }) => !guardrail);
	const { more } = Compare.doubtOf(main as never, state?.confidence ?? 0.95);
	expect(more).toBeGreaterThan(0);
	expect(answer.next[0]).toBe(
		`more conversations would settle it: record ${more} more`,
	);
});
