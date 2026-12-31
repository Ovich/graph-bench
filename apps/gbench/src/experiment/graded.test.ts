// A criterion graded 1 to 5, each output alone, through a whole experiment: the original, versions, more cases, its
// instructions changed, a reader of its own, the final check and the report; the CLI and the page say the same grades.
import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ComparisonDetail, PairDetail } from "@graph-bench/contracts";
import {
	comparisonDetailResponse,
	pairDetailResponse,
} from "../instance/reading/experiment-detail";
import { Overview } from "./reading/overview";
import { FILE, type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

setDefaultTimeout(60_000);

const GRADED =
	'kind: { grade: "How kind is it?", 1: rude, 2: cold, 3: neutral, 4: polite, 5: thanks them }';
/** What decides, graded; the stand-in judge gives 5 to one that thanks or is sorry, 2 to any other. */
const file = (graded = GRADED) =>
	FILE.replace(/ {4}says when: .*/, `    ${graded}`).replace(
		/ {4}kind: Which.*\n/,
		"",
	);

const COLD = "it comes Monday";
const WARM = "sorry for the wait, it comes Monday";

const seen = (shop: Shop, name: string) =>
	Overview.experimentsOf(shop.records)[0]?.versions.find(
		(each) => each.name === name,
	);
const verdictOf = async (shop: Shop, version: string) => {
	const n = seen(shop, version)?.result;
	const detail = (await comparisonDetailResponse(
		shop.records,
		String(n),
	).json()) as ComparisonDetail;
	const verdict = detail.comparison?.verdicts.find(
		({ reading }) => reading === "kind",
	);
	return { n, detail, verdict };
};
const show = (shop: Shop, typed: string) =>
	showExperiment(shop.context, {
		verb: "show",
		args: [typed],
		flags: {},
		folder: shop.folder,
	}).text;
/** The grading files of these handed to judges. */
const gradedIn = (files: readonly string[]) =>
	files
		.map((path) => readFileSync(path, "utf8"))
		.filter((text) => text.includes("Grade each output by this criterion"));

test("a graded criterion through a whole experiment: each version's own grade, on the page and in the CLI", async () => {
	const shop = shopWith({ conversations: 16 });
	shop.write(file());
	expect((await shop.start()).exit).toBe(0);
	await shop.judged(shop.tryIt("original", { cases: "6" }));

	// worse, by grades alone
	const [cold, files] = await Promise.all([
		shop.tryIt(shop.worktree("a", COLD), { cases: "6" }),
		shop.judging(),
	]);
	expect(cold.exit).toBe(0);
	const asked = gradedIn(files);
	expect(asked.length).toBeGreaterThan(0);
	// each judge has the five instructions, and one output at a time
	for (const text of asked) {
		for (const means of ["rude", "cold", "neutral", "polite", "thanks them"])
			expect(text).toContain(means);
		expect(text).not.toContain("output B:");
	}
	// the original's grades are kept, not asked again
	expect(asked.join("\n")).not.toContain("thank you, it comes Monday");
	const worse = await verdictOf(shop, "v1");
	expect(worse.verdict).toMatchObject({
		grader: "single",
		standing: "worse",
		sides: { a: 5, b: 2 },
		difference: { value: -3 },
	});
	expect(show(shop, "v1")).toMatch(/kind.*worse/);

	// one pair whole: both grades and the judges' words
	const pair = (await (
		await pairDetailResponse(shop.records, String(worse.n), "p1")
	).json()) as PairDetail;
	const grades = pair.judgements.filter(({ reading }) => reading === "kind");
	expect(grades.length).toBeGreaterThan(0);
	expect(
		worse.detail.pairs[0]?.readings.find(({ reading }) => reading === "kind"),
	).toMatchObject({ grader: "single", a: 5, b: 2 });

	// more cases: only theirs is graded, all of it counts
	const [, more] = await Promise.all([
		shop.tryIt("v1", { cases: "9" }),
		shop.judging(),
	]);
	expect(gradedIn(more).length).toBeGreaterThan(0);
	expect((await verdictOf(shop, "v1")).verdict).toMatchObject({
		cases: 9,
		sides: { a: 5, b: 2 },
	});

	// better than the version it is built on; as kind as the original
	await shop.judged(
		shop.tryIt(shop.worktree("b", WARM), { cases: "6", against: "v1" }),
	);
	expect((await verdictOf(shop, "v2")).verdict).toMatchObject({
		standing: "better",
		sides: { a: 2, b: 5 },
	});
	await shop.judged(shop.tryIt("v2"));
	const same = seen(shop, "v2");
	expect(show(shop, "v2")).toMatch(/kind/);
	expect(same?.result).toBeGreaterThan(0);

	// an instruction reworded: judged again at the next try, its result kept until then
	const before = seen(shop, "v1")?.result;
	shop.write(file(GRADED.replace("2: cold", "2: curt")));
	const [, anew] = await Promise.all([shop.tryIt("v1"), shop.judging()]);
	expect(gradedIn(anew).some((text) => text.includes("curt"))).toBe(true);
	expect(seen(shop, "v1")?.result).toBeGreaterThan(before ?? 0);
	expect(seen(shop, "v1")?.earlierQuestions).toBeUndefined();

	// a reader of its own: its judges read what it gives
	mkdirSync(join(shop.folder, "readers"), { recursive: true });
	writeFileSync(
		join(shop.folder, "readers", "short.mjs"),
		"export default ({ nodes: [{ output }] }) => `read: ${output.reply ?? output}`;\n",
	);
	shop.write(file(GRADED.replace(" }", ", read: ./readers/short.mjs }")));
	const [readAnew, read] = await Promise.all([
		shop.tryIt("v1"),
		shop.judging(),
	]);
	expect(readAnew.text).not.toContain("fault");
	expect(gradedIn(read).every((text) => text.includes("read: "))).toBe(true);
	expect(gradedIn(read).length).toBeGreaterThan(0);

	// the final check, on cases no version ran on, and the report
	const confirmed = await shop.judged(shop.confirm("v2", "4"));
	expect(confirmed.exit).toBe(0);
	expect(confirmed.text).toContain("kind");
	expect((await shop.finish()).exit).toBe(0);
	shop.records.close();
});

test("a graded criterion added to an experiment already judged: it alone is asked, nothing is replayed, and two replays in three of the original are graded twice", async () => {
	const shop = shopWith();
	mkdirSync(join(shop.folder, "readers"), { recursive: true });
	writeFileSync(
		join(shop.folder, "readers", "short.mjs"),
		"export default ({ nodes: [{ output }] }) => `read: ${output.reply ?? output}`;\n",
	);
	await shop.start();
	await shop.judged(shop.tryIt("original"));
	await shop.judged(shop.tryIt(shop.worktree("a", COLD)));
	const sent = shop.sent.length;
	const opened = await shop.start();
	expect(opened.text).toContain("none is graded: a grade 1 to 5 also says");
	shop.write(
		FILE.replace(
			"  must not worsen:",
			'    facts: { grade: "How true is it?", 1: a, 2: b, 3: c, 4: d, 5: e, read: ./readers/short.mjs }\n  must not worsen:',
		),
	);
	expect((await shop.start()).text).not.toContain("none is graded");
	const tried = async (version: string) => {
		const [answer, files] = await Promise.all([
			shop.tryIt(version),
			shop.judging(),
		]);
		const asked = files.map((path) => readFileSync(path, "utf8"));
		expect(asked.length).toBeGreaterThan(0);
		for (const text of asked) expect(text).toMatch(/^criterion: facts: /m);
		return { text: answer.text, asked: asked.join("\n") };
	};
	expect((await tried("original")).text).toContain(
		"facts 12 of 12 within a point, 12 the same grade",
	);
	// how good it is by itself, before any version
	expect(show(shop, "original")).toMatch(
		/^ {2}facts \(judge\): 5\.00 of 5 · the original against itself /m,
	);
	const { text, asked } = await tried("v1");
	expect(asked).toContain(`read: ${COLD}`);
	expect(asked).not.toContain("read: thank you");
	expect(text).toContain("5.00 → 5.00 of 5");
	expect(shop.sent.length).toBe(sent);
	shop.records.close();
});
