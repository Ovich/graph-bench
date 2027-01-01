// The known-answer test: an edited copy of a judge file, judged by the panel, each answer set beside the right one; no
// comparison counts it.
import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { knownAnswersFolder, knownAnswerTests } from "./known-answers";
import { Experiment } from "./index";
import { judgeVerbOf } from "./judge-verb";
import { answerJudgeFile, type Shop, shopWith } from "./shop.fixture";

async function rehearsed() {
	const shop = shopWith();
	await shop.start();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const [path = ""] = shop.records.comparisons
		.of(1)
		.flatMap(({ setup }) => setup.files)
		.filter(({ grader }) => grader === "pairwise")
		.map((file) => file.path);
	return { shop, text: readFileSync(path, "utf8") };
}

const asked = (shop: Shop, file: string, right: string) =>
	judgeVerbOf()(shop.context, { flags: { test: file, right } });

test("an edited copy is judged by the panel, each answer beside the right one; no result counts it, and the same line gives the same answer", async () => {
	const { shop, text } = await rehearsed();
	const { records } = shop;
	const ids = [...text.matchAll(/^(p-[0-9a-f]{8})$/gm)].map(([id]) => id);
	const copy = join(shop.folder, "..", "copy.txt");
	writeFileSync(copy, text);
	const judgements = () =>
		records.comparisons
			.of(1)
			.flatMap(({ n }) => records.comparisons.judgements(n)).length;
	const before = judgements();

	// what the stand-in judge picks, said right for the first and wrong for the second
	const scratch = join(shop.folder, "..", "scratch.txt");
	writeFileSync(scratch, text);
	answerJudgeFile(scratch);
	const picks = readFileSync(scratch.replace(".txt", ".jsonl"), "utf8")
		.split("\n")
		.map((line) => JSON.parse(line).pick as string);
	const right = `${ids[0]}=${picks[0]}, ${ids[1]}=not ${picks[1]}`;

	const line = asked(shop, copy, right);
	const files = await shop.judging();
	const answer = await line;
	expect(files).toHaveLength(1);
	// its judge is not told it is a test
	expect(files[0]).toContain("exp-1");
	expect(readFileSync(files[0] ?? "", "utf8")).toContain(
		(files[0] ?? "").replace(".txt", ".jsonl"),
	);
	expect(answer.exit).toBe(EXIT.done);
	expect(answer.text).toContain("1 of 2 right answers given");
	expect(answer.text).toContain(`MISSED  ${ids[1]}`);
	expect(answer.text).toContain("no result counts it");
	expect(judgements()).toBe(before);
	expect(Compare.filesToJudge(records, 1)).toEqual([]);

	expect((await asked(shop, copy, right)).text).toBe(answer.text);
	expect(knownAnswerTests(records, 1)).toHaveLength(1);

	await shop.finish();
	Experiment.purge(records, 1);
	expect(knownAnswerTests(records, 1)).toEqual([]);
	expect(existsSync(knownAnswersFolder(records.project, 1))).toBe(false);
}, 30_000);

test("a file that is no judge file, or a right answer it can't be given, is refused with what to type", async () => {
	const { shop, text } = await rehearsed();
	const own = join(shop.folder, "..", "own.txt");
	writeFileSync(own, "criterion of mine\nis it kind?\n");
	expect((await asked(shop, own, "p-00000000=B")).text).toContain(
		"is no judge file",
	);
	const parts = join(shop.folder, "..", "parts.txt");
	writeFileSync(parts, `${text}\nthen read /x/kind-1.part-2-of-2.txt\n`);
	expect((await asked(shop, parts, "p-00000000=B")).text).toContain(
		"in several parts",
	);
	const copy = join(shop.folder, "..", "copy.txt");
	writeFileSync(copy, text);
	const id = /^p-[0-9a-f]{8}$/m.exec(text)?.[0];
	for (const right of ["", `${id}=yes`, "p-00000000=B"]) {
		const { exit, text: said } = await asked(shop, copy, right);
		expect(exit).toBe(EXIT.refused);
		expect(said).toContain("A, B, tie");
	}
}, 30_000);
